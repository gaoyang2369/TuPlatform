const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs"), path = require("node:path")
const { randomFillSync } = require("node:crypto")
const root=path.resolve(__dirname,"..")
const { pages }=require("../dist/utils/auth-flow")

function harness(t, respond) {
  let session, route, page
  const calls=[]
  global.Page = options => { page={...options,data:structuredClone(options.data),setData(update){Object.assign(this.data,update)}} }
  global.wx={
    getStorageSync:()=>session, setStorageSync:(_,s)=>{session=s}, removeStorageSync:()=>{session=null},
    reLaunch:({url})=>{route=url},navigateTo:({url})=>{route=url},setNavigationBarTitle:()=>{},
    getUserCryptoManager:()=>({getRandomValues:({length,success})=>success({randomValues:randomFillSync(new Uint8Array(length)).buffer})}),
    request({url,method,data,header,success,fail}) {
      const resource=url.split("/api/v1")[1]
      calls.push({resource,method,data,header})
      Promise.resolve(respond(resource,data,header)).then(result=>{
        if (result instanceof Error) fail(result)
        else success(result?.statusCode ? result : {statusCode:200,data:result})
      },fail)
    }
  }
  t.after(()=>{delete global.Page;delete global.wx})
  return {calls,get route(){return route},get session(){return session},set session(v){session=v},open(name,query={}){
    const module=require.resolve("../dist/pages/"+name+"/index")
    delete require.cache[module];require(module);page.onLoad?.(query);return page
  }}
}
test("注册的所有页面、底栏、模板和导航均存在", () => {
  const app=require("../app.json")
  for (const p of [...app.pages,...Object.values(app.usingComponents).map(p=>p.slice(1))]) {
    for (const ext of ["json","wxml","ts"]) assert.ok(fs.existsSync(path.join(root,p+"."+ext)),p+"."+ext)
    const source=fs.readFileSync(path.join(root,p+".wxml"),"utf8")
    for(const [,file] of source.matchAll(/<include src="([^"]+)"/g)) assert.ok(fs.existsSync(path.resolve(root,path.dirname(p),file)))
    for(const [,url] of source.matchAll(/url="\/(pages\/[^"?]+)(?:\?|")/g)) assert.ok(app.pages.includes(url),url)
  }
  assert.ok(fs.existsSync(path.join(root,"assets/share.png")))
})
for (const role of ["TUTOR","REQUESTER"]) test(role+" 注册、重发、登录、选身份、刷新和退出",async t=>{
  const account={id:"actor",account:"fixture",businessIdentity:null}
  const h=harness(t,(p,data,headers)=>{
    if(p==="/auth/register") {assert.equal(data.adultConfirmed,true);assert.equal(headers.Authorization,undefined);return {registrationFlowId:"flow",registrationContext:"proof",mailAccepted:true}}
    if(p==="/auth/resend-verification"){assert.deepEqual(data,{registrationFlowId:"flow",registrationContext:"proof"});return {accepted:true}}
    if(p==="/auth/miniprogram/login")return {account,sessionToken:"token"}
    assert.equal(headers.Authorization,"Bearer token")
    if(p==="/me/business-identity"){assert.match(headers["Idempotency-Key"],/^[\da-f-]{36}$/);account.businessIdentity=data.identity;return account}
    if(p==="/me")return account
    if(p==="/auth/miniprogram/logout")return {statusCode:204}
    assert.fail(p)
  })
  await h.open("index").refresh()
  const reg=h.open("register")
  reg.setData({email:"test@example.invalid",account:"fixture",password:"synthetic",confirm:"synthetic",adult:true,policies:true})
  await reg.submit(); assert.equal(reg.data.done,true);assert.equal(reg.data.password,"")
  await reg.resend();assert.match(reg.data.notice,/重新发送/)
  const login=h.open("login");login.setData({account:"fixture",password:"synthetic"})
  await login.login();assert.equal(h.route,pages.identity)
  const identity=h.open("identity")
  identity.setData({role,confirmed:true})
  await identity.submit(); assert.equal(h.session.account.businessIdentity,role)
  const home=role==="TUTOR"?pages.requests:pages.teachers
  assert.equal(h.route,home)
  await h.open("index").refresh();assert.equal(h.route,home)
  const profile=h.open("profile");profile.onShow();assert.equal(profile.data.name,"fixture")
  await profile.logout();assert.equal(h.session,null);assert.equal(h.route,"/pages/index/index")
})
for (const teacher of [true,false]) test((teacher?"邀请":"投递")+"从详情核对到未知回执重试，进入同一撮合",async t=>{
  const role=teacher?"REQUESTER":"TUTOR", writes=[]
  const h=harness(t,(p,data,headers)=>{
    if(p==="/teachers/target")return {id:"target",displayName:"示例老师",profileVersion:7,categoryCodes:[],areaCodes:[],serviceModes:[],introduction:""}
    if(p.endsWith("/reviews"))return {items:[],nextCursor:null}
    if(p==="/public/requests/target")return {id:"target",submissionId:"submission",title:"示例需求"}
    if(p==="/me/profile")return {version:9,teacher:{public:true}}
    if(p==="/me/contacts")return {version:2,phone:null,wechat:null}
    if(p==="/matches"){
      writes.push({data,headers})
      return writes.length===1 ? new Error("connection") : {match:{id:"match"}}
    }
    assert.fail(p)
  })
  h.session={account:{id:"actor",businessIdentity:role},sessionToken:"token"}
  const detail=h.open(teacher?"teacher-detail":"request-detail",{id:"target"})
  await detail.onShow();await detail.open()
  assert.equal(detail.data.ready,true)
  await detail.send();assert.equal(detail.data.unknown,true)
  detail.close();assert.equal(detail.data.opened,true)
  await detail.send()
  assert.deepEqual(writes[0],writes[1]);assert.equal(writes[0].data.kind,teacher?"DIRECT_INVITATION":"APPLICATION")
  assert.equal(writes[0].data.expectedTeacherProfileVersion,teacher?7:9)
  assert.deepEqual(writes[0].data.contactExchange,{agree:true,expectedVersion:2})
  assert.equal(h.route,pages.matches+"?matchId=match")
})
test("访客分享页只读公开投影，登录入口携带原名片路径",async t=>{
  const h=harness(t,p=>{assert.equal(p,"/public/teachers/target");return {id:"target",displayName:"示例老师",categoryCodes:[],areaCodes:[],serviceModes:[],introduction:""}})
  const detail=h.open("teacher-detail",{id:"target",shared:"1"})
  await detail.onShow();await detail.open()
  assert.equal(h.calls.length,1);assert.equal(h.route,pages.login+"?redirect="+encodeURIComponent(detail.onShareAppMessage().path))
})
test("找回密码只提交邮箱并给出一致的收件指引",async t=>{
  const h=harness(t,(p,data)=>{assert.equal(p,"/auth/forgot-password");assert.deepEqual(data,{email:"sample@example.invalid"});return {accepted:true}})
  const reg=h.open("register",{mode:"forgot"});reg.setData({email:"sample@example.invalid"});await reg.submit();assert.match(reg.data.notice,/如果邮箱/)
})

test("访客列表可翻页、刷新；旧筛选响应不会覆盖最新选择",async t=>{
  let releaseOld, refreshes=0
  const h=harness(t,p=>{
    if(p==="/publishing-options") return {categories:["DRAWING","DANCE"],districts:[{code:"SZ_PINGSHAN",label:"坪山区"}],serviceModes:["OFFLINE"]}
    if(p==="/public/requests") return {items:[{id:"a"}],nextCursor:"page2"}
    if(p==="/public/requests?cursor=page2") return {items:[{id:"a"},{id:"b"}],nextCursor:null}
    if(p.endsWith("=DRAWING")) return new Promise(resolve=>{releaseOld=resolve})
    if(p.endsWith("=DANCE")) return {items:[{id:"dance"}],nextCursor:null}
    assert.fail(p)
  })
  global.wx.stopPullDownRefresh=()=>refreshes++
  const list=h.open("requests")
  await list.onShow()
  assert.equal(list.data.categories[0].label,"绘画")
  await list.onReachBottom()
  assert.deepEqual(list.data.items.map(x=>x.id),["a","b"])
  const slow=list.apply({...list.data.filters,category:"DRAWING"})
  await list.apply({...list.data.filters,category:"DANCE"})
  releaseOld({items:[{id:"late"}],nextCursor:null});await slow
  assert.deepEqual(list.data.items.map(x=>x.id),["dance"])
  await list.reset();await list.onPullDownRefresh()
  assert.equal(refreshes,1);assert.deepEqual(list.data.items.map(x=>x.id),["a"])
  await h.open("teachers").onShow()
  assert.equal(h.route,pages.login+"?redirect="+encodeURIComponent(pages.teachers))
})
test("资料未公开时停止投递预检，展示名缺失时要求重新核对",async t=>{
  const h=harness(t,p=>{
    if(p==="/public/requests/r") return {id:"r",submissionId:"s",title:"示例需求"}
    if(p==="/me/profile") return {version:1,teacher:{public:false}}
    if(p==="/teachers/t") return {id:"t",profileVersion:1,displayName:"示例老师",categoryCodes:[],serviceModes:[],areaCodes:[],introduction:""}
    if(p.endsWith("/reviews")) return {items:[],nextCursor:null}
    if(p==="/me/contacts") return {version:0,phone:null,wechat:null}
    if(p==="/matches") return {statusCode:422,data:{code:"PROFILE_REQUIRED",message:"请完善展示名"}}
    assert.fail(p)
  })
  h.session={sessionToken:"tutor",account:{id:"t",businessIdentity:"TUTOR"}}
  const request=h.open("request-detail",{id:"r"});await request.onShow();await request.open();await request.send()
  assert.equal(request.data.needsProfile,true);assert.equal(request.data.ready,false)
  assert.deepEqual(h.calls.map(x=>x.resource),["/public/requests/r","/me/profile"])
  h.session={sessionToken:"parent",account:{id:"p",businessIdentity:"REQUESTER"}}
  const teacher=h.open("teacher-detail",{id:"t"});await teacher.onShow();await teacher.open();await teacher.send()
  assert.equal(teacher.data.needsProfile,true);assert.equal(teacher.data.unknown,false);assert.equal(teacher.data.ready,false)
  await teacher.reread();assert.equal(teacher.data.ready,true)
})
test("每次不同意向可生成独立的 UUID v4",async t=>{
  harness(t,assert.fail)
  const { idempotencyKey }=require("../dist/utils/uuid")
  const a=await idempotencyKey(), b=await idempotencyKey()
  assert.match(a,/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
  assert.notEqual(a,b)
})
