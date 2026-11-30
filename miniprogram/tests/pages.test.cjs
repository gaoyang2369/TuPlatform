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
  assert.deepEqual([...app.pages].sort(), fs.readdirSync(path.join(root,"pages")).map(name=>"pages/"+name+"/index").sort())
  const components = new Set(Object.values(app.usingComponents))
  for (const route of app.pages) for (const component of Object.values(require(path.join(root,route+".json")).usingComponents || {})) components.add(component)
  for (const p of [...app.pages,...[...components].map(p=>p.slice(1))]) {
    for (const ext of ["json","wxml","ts"]) assert.ok(fs.existsSync(path.join(root,p+"."+ext)),p+"."+ext)
    const source=fs.readFileSync(path.join(root,p+".wxml"),"utf8")
    assert.doesNotMatch(source + fs.readFileSync(path.join(root,p+".ts"),"utf8"), /account-page|templates\/account\.wxml|复制网页版资料入口|请在邻课网页版|占位页/)
    for(const [,file] of source.matchAll(/<(?:include|import) src="([^"]+)"/g)) assert.ok(fs.existsSync(path.resolve(root,path.dirname(p),file)))
    for(const [,url] of source.matchAll(/url="\/(pages\/[^"?]+)(?:\?|")/g)) assert.ok(app.pages.includes(url),url)
  }
  assert.ok(fs.existsSync(path.join(root,"assets/share.png")))
  for (const stale of ["templates/account.wxml","utils/account-page.ts"]) assert.equal(fs.existsSync(path.join(root,stale)),false)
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
    if(p==="/me/profile")return {displayName:"合成展示名",version:1,teacher:role==="TUTOR"?{public:false}:null}
    if(p==="/profile-options")return {categoryCodes:[],serviceModes:[],areaCodes:[]}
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
  const profile=h.open("profile");await profile.onShow();assert.equal(profile.data.form.displayName,"合成展示名")
  assert.equal(profile.data.tabs.length,role==="TUTOR"?4:2)
  await profile.logout();assert.equal(h.session,null);assert.equal(h.route,pages.login)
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

const tap = dataset => ({currentTarget:{dataset}})
function m2Match(patch={}) {
  return {id:"match",roundId:"round",requestId:"request",state:"WAITING",version:2,myRole:"TUTOR",teacherPublic:true,
    teacherSnapshot:{id:"tutor",displayName:"合成老师",categoryCodes:[],serviceModes:[],areaCodes:[],introduction:""},
    submissionSnapshot:{title:"合成需求",publisherDisplayName:"合成家长"},canAccept:true,canReject:true,waitingForMe:true,...patch}
}
const ownContacts={version:4,phone:null,wechat:"fixture-own",fieldVersions:{phone:0,wechat:4}}
function signIn(h,role){h.session={sessionToken:"fixture-token",account:{id:"actor",businessIdentity:role}}}
test("接受前核对本人字段，网络未知时复用回应；409 后重新读取",async t=>{
  let state="WAITING",attempt=0
  const h=harness(t,p=>{
    if(p==="/matches/match")return m2Match({state})
    if(p==="/me/contacts")return ownContacts
    if(p.endsWith("/accept")){if(++attempt===1)return new Error("network");state="MUTUAL";return m2Match({state})}
    if(p.endsWith("?statusOnly=true"))return {roundId:"round",version:3,myConsent:true,canViewContacts:true}
    if(p.endsWith("/request-cooperation"))return {statusCode:409,data:{code:"MATCH_STATE_CHANGED",message:"请重读"}}
    assert.fail(p)
  })
  signIn(h,"TUTOR");let confirmations=0
  wx.showModal=o=>{if(++confirmations===1)assert.match(o.content,/fixture-own/);o.success({confirm:true})}
  const page=h.open("match-detail",{id:"match"});t.after(()=>page.onUnload())
  await page.onShow();assert.deepEqual(h.calls.map(c=>c.resource),["/matches/match"])
  await page.act(tap({action:"accept"}));assert.equal(page.data.unknown,true)
  await page.act(tap({}));assert.equal(page.data.unknown,false);assert.equal(confirmations,1)
  const writes=h.calls.filter(c=>c.resource.endsWith("/accept"));assert.deepEqual(writes[0],writes[1])
  assert.deepEqual(writes[0].data,{roundId:"round",expectedVersion:2,contactExchange:{agree:true,expectedVersion:4}})
  await page.act(tap({action:"request-cooperation"}));assert.equal(page.data.conflict,true)
  await page.refresh();assert.equal(page.data.conflict,false)
})
test("明文只在主动查看后出现；切后台、迟到响应、撤回均清空联系方式及地址",async t=>{
  let delay=false,release,permitted=true,version=2
  const grant=()=>({roundId:"round",version,myConsent:permitted,canViewContacts:permitted,otherSharedContacts:{wechat:"fixture-private"}})
  const h=harness(t,(p,body)=>{
    if(p==="/matches/match")return m2Match({state:"MUTUAL",contactsExchanged:true,exact_address:"合成具体地址"})
    if(p==="/me/contacts")return ownContacts
    if(p.endsWith("statusOnly=true"))return grant() // even unexpected fields cannot enter page data
    if(p.endsWith("reveal=true"))return delay?new Promise(resolve=>{release=()=>resolve(grant())}):grant()
    if(p.endsWith("/contact-consent")){assert.equal(body.expectedGrantVersion,version);permitted=false;version++;return grant()}
    assert.fail(p)
  })
  signIn(h,"TUTOR");wx.showModal=o=>o.success({confirm:true})
  const page=h.open("match-detail",{id:"match"});t.after(()=>page.onUnload())
  const hidden=()=>assert.doesNotMatch(JSON.stringify(page.data),/fixture-private|合成具体地址/)
  await page.onShow();hidden();assert.ok(!h.calls.some(c=>c.resource.endsWith("reveal=true")))
  await page.reveal();assert.equal(page.data.wechat,"fixture-private");assert.equal(page.data.address,"合成具体地址")
  page.onHide();hidden();await page.onShow();hidden()
  delay=true;const late=page.reveal();page.onHide();release();await late;hidden()
  delay=false;await page.onShow();await page.reveal();permitted=false;version++;await page.checkConsent();hidden()
  permitted=true;version++;await page.checkConsent();await page.reveal();await page.act(tap({action:"stop"}));hidden()
  assert.ok(h.calls.some(c=>c.method==="DELETE" && c.header["Idempotency-Key"]))
})
test("双盲互评按轮次读取，过期轮次禁止提交，回复只针对被评方",async t=>{
  let round="wrong",submitted=false,reply=null
  const form={dimensions:["沟通"],tags:["守时"]}, review={id:"review",roundId:"round",overallScore:5,subScores:{沟通:5},tags:[],content:"合成评语"}
  const h=harness(t,(p,body,header)=>{
    if(body){assert.ok(header["Idempotency-Key"])
      if(p.endsWith("/reply"))reply=body.content
      else {assert.deepEqual(body,{roundId:"round",subScores:{沟通:5},tags:["守时"],content:""});submitted=true}
      return {statusCode:204}
    }
    return {roundId:round,canSubmit:!submitted,form,reviews:[{...review,mine:false,published:submitted,replyContent:reply}]}
  })
  signIn(h,"REQUESTER");const page=h.open("match-reviews",{id:"match",roundId:"round"})
  await page.onShow();assert.match(page.data.error,/新轮次/);assert.equal(page.data.canSubmit,false)
  round="round";await page.load();assert.equal(page.data.reviews.length,0)
  page.score(tap({name:"沟通",n:5}));page.tag(tap({tag:"守时"}));await page.save(tap({}))
  assert.equal(page.data.canSubmit,false);assert.equal(page.data.reviews[0].published,true)
  page.setData({replies:{review:"合成回复"}});await page.save(tap({id:"review"}));await page.save(tap({id:"review"}))
  assert.equal(h.calls.filter(c=>c.resource.endsWith("/reply")).length,1)
})
const publishOptions={categories:["DRAWING"],streets:["PS_PINGSHAN"],areaHints:[],audienceStages:["ADULT","PRIMARY"],serviceModes:["ONLINE"],
  policiesAccepted:false,publisherDeclarations:[{code:"SELF_ADULT",label:"成年本人"},{code:"GUARDIAN_OF_MINOR",label:"监护人"}]}
test("新建仅本地初始化，创建回执可重试，版本冲突保留输入，提交后显示进度和推荐",async t=>{
  let created=0,conflict=true,saved
  const h=harness(t,(p,body,header)=>{
    if(p==="/publishing-options")return publishOptions
    if(p==="/requests"){
      if(++created===1)return new Error("lost")
      return saved={id:"draft",status:"DRAFT",fields:body.fields,version:0,latestSubmission:null}
    }
    if(p.endsWith("/draft/draft")){
      if(conflict){conflict=false;saved={...saved,version:1,fields:{...saved.fields,title:"其他页面已保存"}}
        return {statusCode:409,data:{code:"VERSION_CONFLICT",message:"版本已变化"}}}
      assert.equal(body.expectedVersion,1);return saved={...saved,fields:body.fields,version:2}
    }
    if(p.endsWith("/submit")){assert.ok(header["Idempotency-Key"])
      assert.deepEqual(body,{expectedVersion:2,publisherDeclaration:"SELF_ADULT",declarationVersion:"publisher-v1",policiesAccepted:true})
      saved={...saved,status:"PENDING_REVIEW",latestSubmission:{fields:saved.fields,publisherDeclaration:"SELF_ADULT"}};return {}
    }
    if(p.endsWith("recommended-teachers"))return {items:[]}
    if(p==="/requests/draft")return saved
    assert.fail(p)
  })
  signIn(h,"REQUESTER");const page=h.open("request-editor",{create:"1"});t.after(()=>page.onUnload())
  await page.onShow();assert.equal(h.calls.length,1)
  page.change({...page.data.form,title:"合成草稿",audienceStageCode:"ADULT"})
  await page.next();assert.equal(page.data.unknown,true);await page.retry()
  const creates=h.calls.filter(c=>c.resource==="/requests");assert.deepEqual(creates[0],creates[1])
  page.change({...page.data.form,title:"我修改的标题"});await page.next();assert.equal(page.data.conflict,true)
  await page.readLatest();assert.equal(page.data.form.title,"我修改的标题")
  page.useLatest(tap({keep:"yes"}));page.onHide();page.onShow()
  await new Promise(resolve=>setTimeout(resolve,1550));assert.equal(saved.fields.title,"其他页面已保存")
  await page.next();assert.equal(saved.fields.title,"我修改的标题")
  await page.next();assert.equal(page.data.step,3)
  await page.submit();assert.equal(page.data.errors[0].key,"publisherDeclaration")
  page.declare({detail:{value:"SELF_ADULT"}});page.policy({detail:{value:["yes"]}})
  await page.submit();assert.equal(page.data.status,"PENDING_REVIEW");assert.equal(page.data.editing,false)
  page.matches();assert.equal(h.route,pages.matches+"?requestId=draft")
})

test("按需求筛选分页，待我回应置顶；深链及老师身份分流", async t=>{
  const requestId="request", calls=[]
  const h=harness(t,p=>{
    calls.push(p)
    if(p==="/me/matches?requestId=request")return {items:[m2Match({id:"first",waitingForMe:false})],nextCursor:"page+"}
    if(p.endsWith("cursor=page%2B"))return {items:[m2Match({id:"second"})],nextCursor:null}
    if(p==="/me/matches?state=completed&requestId=request")return {items:[],nextCursor:null}
    assert.fail(p)
  })
  signIn(h,"TUTOR")
  const list=h.open("matches",{requestId})
  await list.onShow();await list.onReachBottom()
  assert.deepEqual(list.data.items.map(m=>m.id),["second","first"]);assert.equal(list.data.count,1)
  await list.filter(tap({id:"completed"}));assert.equal(list.data.items.length,0)
  wx.stopPullDownRefresh=()=>{};await list.onPullDownRefresh();assert.equal(calls.length,4)
  h.open("matches",{matchId:"match"}).onShow();assert.equal(h.route,pages.matchDetail+"?id=match")
  h.open("my-requests").onShow();assert.equal(h.route,pages.requests)
  h.session=null;h.open("request-editor",{create:"1"}).onShow()
  assert.equal(h.route,pages.login+"?redirect="+encodeURIComponent(pages.editor+"?create=1"))
})
test("无联系方式可进入本人填写，变更后的字段版本用于本轮重新同意",async t=>{
  let contacts={...ownContacts,version:0,wechat:null,fieldVersions:{phone:0,wechat:0}},agreed=false
  const h=harness(t,(p,body,header)=>{
    if(p==="/matches/match")return m2Match({state:"MUTUAL"})
    if(p==="/me/profile")return {displayName:"合成需求方",version:1,teacher:null}
    if(p==="/me/contacts"){
      if(!body)return contacts
      assert.deepEqual(body,{expectedVersion:0,phone:null,wechat:"synthetic-contact"})
      contacts={...ownContacts,wechat:body.wechat};return {contacts,affectedGrantCount:1}
    }
    if(p.endsWith("statusOnly=true"))return {roundId:"round",version:7,myConsent:agreed,requiresReconfirmation:!agreed,canViewContacts:false}
    if(p.endsWith("/contact-consent")){
      assert.ok(header["Idempotency-Key"])
      assert.deepEqual(body,{roundId:"round",expectedGrantVersion:7,agree:true,selectedFields:["WECHAT"],expectedContactFieldVersions:contacts.fieldVersions})
      agreed=true;return {}
    }
    assert.fail(p)
  })
  signIn(h,"REQUESTER");wx.showModal=o=>o.success({confirm:true})
  const detail=h.open("match-detail",{id:"match"});t.after(()=>detail.onUnload())
  await detail.onShow();assert.equal(detail.data.hasOwn,false);detail.profile();assert.equal(h.route,pages.profile+"?tab=contacts");detail.onHide()
  const profile=h.open("profile",{tab:"contacts"});await profile.onShow()
  profile.input({...tap({key:"wechat"}),detail:{value:"synthetic-contact"}})
  await profile.saveContacts();assert.equal(profile.data.contactDirty,false);profile.onHide()
  await detail.onShow();assert.equal(detail.data.hasOwn,true);assert.equal(detail.data.grant.requiresReconfirmation,true)
  await detail.act(tap({action:"agree"}));assert.equal(detail.data.grant.myConsent,true);assert.equal(detail.data.revealed,false)
})
test("我的需求分页展示推荐，仅可删除无历史草稿；修订后重新声明",async t=>{
  const make=(id,status,submitted=false)=>({id,status,version:3,fields:{title:id},latestSubmission:submitted?{fields:{title:id},publisherDeclaration:"SELF_ADULT",reviewFeedback:"合成反馈"}:null})
  let deleted=false,owner=make("past","REJECTED",true),approved=false
  const h=harness(t,(p,body,header)=>{
    if(p==="/me/requests")return {items:[make("pending","PENDING_REVIEW",true),...(deleted?[]:[make("draft","DRAFT")])],nextCursor:"more"}
    if(p.endsWith("cursor=more"))return {items:[owner],nextCursor:null}
    if(p.endsWith("recommended-teachers"))return {items:[{id:"recommended",displayName:"合成老师",reasons:[]}]}
    if(p==="/requests/draft"){assert.deepEqual(body,{expectedVersion:3});deleted=true;return {statusCode:204}}
    if(p==="/publishing-options")return publishOptions
    if(p==="/requests/past")return owner
    if(p.endsWith("/revisions")){assert.ok(header["Idempotency-Key"]);assert.deepEqual(body,{expectedVersion:3});owner={...owner,status:"DRAFT",version:4};return {}}
    assert.fail(p)
  })
  signIn(h,"REQUESTER");wx.showModal=o=>o.success({confirm:approved})
  const list=h.open("my-requests");await list.onShow();await list.onReachBottom()
  assert.equal(list.data.items.length,3);assert.ok(h.calls.some(c=>c.resource.includes("recommended-teachers")))
  list.teacher(tap({id:"recommended"}));assert.equal(h.route,pages.teacher+"?id=recommended")
  await list.remove(tap({id:"draft"}));assert.equal(deleted,false)
  approved=true;await list.remove(tap({id:"pending"}));await list.remove(tap({id:"draft"}));assert.equal(deleted,true)
  const editor=h.open("request-editor",{id:"past"});await editor.onShow()
  assert.equal(editor.data.editing,false);assert.equal(editor.data.feedback,"合成反馈")
  await editor.revise();assert.equal(editor.data.editing,true);assert.equal(editor.data.step,1);assert.equal(editor.data.declaration,"")
})
test("首次自动保存期间继续输入，后续保存跟进新版本",async t=>{
  let release,startedResolve
  const started=new Promise(r=>startedResolve=r)
  const h=harness(t,(p,body)=>{
    if(p==="/publishing-options")return publishOptions
    if(p==="/requests")return new Promise(resolve=>{release=()=>resolve({id:"d",status:"DRAFT",version:0,fields:body.fields});startedResolve()})
    if(p==="/requests/d/draft"){assert.equal(body.expectedVersion,0);assert.equal(body.fields.title,"第二次输入");return {id:"d",status:"DRAFT",version:1,fields:body.fields}}
    assert.fail(p)
  })
  signIn(h,"REQUESTER");const page=h.open("request-editor",{create:"1"});t.after(()=>page.onUnload())
  await page.onShow();page.change({...page.data.form,title:"第一次输入"})
  const pending=page.save(false,true);await started
  page.change({...page.data.form,title:"第二次输入"});release();await pending
  assert.equal(page.data.dirty,true);assert.equal(page.data.form.title,"第二次输入")
  await page.manual();assert.equal(page.data.dirty,false)
})

test("创建回执丢失期间的无效新输入不妨碍找回原草稿",async t=>{
  let loseResponse,startedResolve
  const started=new Promise(r=>startedResolve=r)
  const h=harness(t,(p,body)=>{
    if(p==="/publishing-options")return publishOptions
    if(p==="/requests"){
      if(!loseResponse)return new Promise(resolve=>{loseResponse=()=>resolve(new Error("lost response"));startedResolve()})
      return {id:"original",version:0,status:"DRAFT",fields:body.fields}
    }
    assert.fail(p)
  })
  signIn(h,"REQUESTER");const page=h.open("request-editor",{create:"1"});t.after(()=>page.onUnload())
  await page.onShow();page.change({...page.data.form,title:"已发送的标题"})
  const pending=page.save(false,true);await started
  page.change({...page.data.form,frequencyMode:"PER_WEEK",frequencyCount:"19"});loseResponse();await pending
  assert.equal(page.data.unknown,true);await page.retry()
  const writes=h.calls.filter(c=>c.method==="POST")
  assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1])
  assert.equal(page.data.unknown,false);assert.equal(page.data.id,"original")
  assert.equal(page.data.form.frequencyCount,"19");assert.equal(page.data.errors[0].key,"frequency");assert.equal(page.data.step,2)
})

const profileOptions = {categoryCodes:["DRAWING"],serviceModes:["ONLINE","OFFLINE"],areaCodes:["PS_PINGSHAN"]}
function tutorProfile() {
  return {displayName:"合成老师", avatar_url:null, version:1, teacher:{
    public:false, categoryCodes:["DRAWING"], serviceModes:["ONLINE"], areaCodes:[], introduction:"合成教学介绍",
    teachGrades:["初中"],teachSubjects:["绘画"],casesJson:[{student_grade:"初中",focus:"构图",outcome:"独立构图"}]
  }}
}
const enter = (page,key,value) => page.input({...tap({key}),detail:{value}})

test("老师同页四栏共享草稿，跨栏报错、冲突核对、公开回执重试及停止公开",async t=>{
  let saved=tutorProfile(), saves=0,receipt, confirm=true
  const h=harness(t,(path,body,header)=>{
    if(path==="/me/profile")return structuredClone(saved)
    if(path==="/profile-options")return profileOptions
    if(path==="/me/teacher-profile"){
      if (++saves===1) return {statusCode:422,data:{fieldErrors:{casesJson:"请核对案例"}}}
      if (saves===2) {
        saved={...saved,version:2,teacher:{...saved.teacher,schoolName:"其他页面已更新院校"}}
        return {statusCode:409,data:{code:"VERSION_CONFLICT",message:"请核对版本"}}
      }
      assert.equal(body.expectedVersion,2)
      assert.equal(body.schoolName,"其他页面已更新院校")
      return saved={...saved,displayName:body.displayName,version:3,teacher:{...saved.teacher,...body}}
    }
    if(path.endsWith("/publish")){
      assert.equal(body.expectedVersion,3)
      if (!receipt) {receipt=header["Idempotency-Key"]; return new Error("lost")}
      assert.equal(header["Idempotency-Key"],receipt)
      return saved={...saved,version:4,teacher:{...saved.teacher,public:true}}
    }
    if(path.endsWith("/unpublish")){
      assert.notEqual(header["Idempotency-Key"],receipt);assert.equal(body.expectedVersion,4)
      return saved={...saved,version:5,teacher:{...saved.teacher,public:false}}
    }
    assert.fail(path)
  })
  signIn(h,"TUTOR"); wx.showModal=o=>o.success({confirm})
  const page=h.open("profile",{section:"verifications"});await page.onShow()
  assert.equal(page.data.tab,"verifications");assert.equal(page.data.active,pages.profile)
  await page.switchTab(tap({tab:"basic"}));enter(page,"displayName","草稿展示名")
  await page.switchTab(tap({tab:"resume"}));page.editCases(tap({}));assert.equal(page.data.form.casesJson.length,2)
  page.editCases(tap({index:1}));await page.switchTab(tap({tab:"basic"}))
  assert.equal(page.data.form.displayName,"草稿展示名")
  assert.equal(page.onShareAppMessage().path,"/pages/index/index")
  await page.save();assert.equal(page.data.tab,"resume");assert.match(page.data.error,/核对案例/)
  await page.save();assert.equal(page.data.profileConflict,true)
  await page.readLatest();assert.equal(page.data.form.displayName,"草稿展示名")
  page.resolveConflict(tap({keep:"yes"}));assert.equal(page.data.form.schoolName,"其他页面已更新院校")
  await page.save();assert.equal(page.data.dirty,false)
  page.previewPublish();assert.equal(page.data.tutor.title,"草稿展示名")
  await page.publish();assert.equal(page.data.uncertain,true)
  await page.retryVisibility();assert.equal(page.data.profile.teacher.public,true)
  enter(page,"displayName","新草稿")
  const card=page.onShareAppMessage()
  assert.equal(card.path,pages.teacher+"?id=actor&shared=1");assert.ok(!card.title.includes("新草稿"))
  wx.showActionSheet=o=>{assert.deepEqual(o.itemList,["停止公开","切换账号","退出登录"]);o.success({tapIndex:0})}
  confirm=false;await page.more();assert.equal(page.data.profile.teacher.public,true)
  confirm=true;await page.more();assert.equal(page.data.profile.teacher.public,false)
  assert.equal(page.data.form.displayName,"新草稿");assert.equal(page.data.dirty,true)
})
test("私密联系人冲突可保留输入或采纳最新值，后台清理画面，保存和退出均可取消",async t=>{
  let contacts={version:1,phone:null,wechat:"原始"}, confirm=false, writes=0
  const h=harness(t,(p,body)=>{
    if(p==="/me/profile")return {displayName:"需求方",version:1,teacher:null}
    if(p==="/auth/miniprogram/logout")return {statusCode:204}
    assert.equal(p,"/me/contacts")
    if(!body)return contacts
    if(++writes===1){
      contacts={version:2,phone:"10000000000",wechat:"新版"}
      return {statusCode:409,data:{code:"VERSION_CONFLICT"}}
    }
    assert.deepEqual(body,{expectedVersion:2,phone:"10000000000",wechat:null})
    return {contacts:{...contacts,version:3,wechat:null},affectedGrantCount:1}
  })
  signIn(h,"REQUESTER");wx.showModal=o=>o.success({confirm})
  const page=h.open("profile",{tab:"contacts"});await page.onShow();enter(page,"wechat","")
  await page.saveContacts();assert.equal(writes,0)
  confirm=true;await page.saveContacts();assert.equal(page.data.contactConflict,true)
  await page.readLatest();assert.ok(page.data.differences.some(d=>d.value==="新版"))
  page.resolveConflict(tap({keep:"yes"}));assert.deepEqual(page.data.contact,{phone:"10000000000",wechat:""})
  page.onHide();assert.deepEqual(page.data.contact,{phone:"",wechat:""})
  await page.onShow();assert.equal(page.data.contactDirty,true);await page.saveContacts();assert.match(page.data.notice,/重新确认/)
  enter(page,"wechat","另一项修改");confirm=false
  wx.showActionSheet=o=>{assert.deepEqual(o.itemList,["切换账号","退出登录"]);o.success({tapIndex:0})}
  await page.more();assert.ok(h.session);confirm=true;await page.more();assert.equal(h.session,null);assert.equal(h.route,pages.login)
})
test("未公开老师可从原草稿或本人保存值预览，访客及他人编号无法读取",async t=>{
  const h=harness(t,p=>{if(p==="/me/profile")return tutorProfile();if(p==="/profile-options")return profileOptions;assert.fail(p)})
  signIn(h,"TUTOR");const page=h.open("profile");await page.onShow();enter(page,"displayName","最新输入")
  page.preview();assert.equal(h.route,pages.teacher+"?id=actor&preview=1")
  page.route=pages.profile.slice(1);page.onHide();const preview=h.open("teacher-detail",{id:"actor",preview:"1"})
  global.getCurrentPages=()=>[page,preview];t.after(()=>delete global.getCurrentPages)
  const count=h.calls.length
  await preview.onShow();await preview.open();assert.equal(h.calls.length,count);assert.equal(preview.data.tutor.title,"最新输入")
  assert.equal(preview.onShareAppMessage().path,"/pages/index/index");assert.equal(preview.data.opened,false)
  global.getCurrentPages=()=>[preview];await preview.load();assert.equal(preview.data.tutor.title,"合成老师")
  const other=h.open("teacher-detail",{id:"other",preview:"1"});await other.onShow();assert.match(other.data.error,/仅可预览本人/)
  h.session=null;await preview.onShow();assert.equal(preview.data.tutor,null);assert.match(preview.data.error,/仅可预览本人/)
})
test("分享访客登录回到指定老师，使用读取的公开版本号继续发起邀请",async t=>{
  const h=harness(t,(p,body)=>{
    if(p==="/public/teachers/target")return {...tutorProfile().teacher,id:"target",displayName:"公开老师",profileVersion:5}
    if(p==="/auth/miniprogram/login")return {sessionToken:"signed",account:{id:"actor",businessIdentity:"REQUESTER"}}
    if(p==="/me/contacts")return {version:1,phone:null,wechat:null}
    if(p==="/matches"){assert.equal(body.expectedTeacherProfileVersion,5);assert.equal(body.tutorUserId,"target");return {match:{id:"match"}}}
    assert.fail(p)
  })
  let detail=h.open("teacher-detail",{id:"target",shared:"1"});await detail.onShow();await detail.open()
  const login=h.open("login",{redirect:h.route.split("redirect=")[1]})
  login.setData({account:"fixture",password:"synthetic"});await login.login();assert.equal(h.route,pages.teacher+"?id=target&shared=1")
  detail=h.open("teacher-detail",{id:"target",shared:"1"});await detail.onShow();await detail.open();await detail.send()
  assert.equal(h.route,pages.matches+"?matchId=match")
})

function nativeFiles() {
  const uploads=[], opened=[], removed=[]
  wx.env={USER_DATA_PATH:"wxfile://user"}
  wx.chooseMedia=o=>{assert.equal(o.count,1);assert.deepEqual(o.mediaType,["image"]);assert.deepEqual(o.sizeType,["compressed"])
    o.success({tempFiles:[{tempFilePath:"wxfile://photo.jpg",size:300}]})}
  wx.getImageInfo=o=>o.success({type:"jpeg"})
  wx.cropImage=o=>{assert.equal(o.cropScale,"1:1");o.success({tempFilePath:"wxfile://square.jpg"})}
  wx.chooseMessageFile=o=>{assert.deepEqual(o.extension,["pdf"]);o.success({tempFiles:[{name:"合成.pdf",path:"wxfile://unnamed",size:1200}]})}
  wx.getFileSystemManager=()=>({statSync:()=>({size:110}),mkdirSync(){},copyFileSync(){},rmdirSync:p=>removed.push(p)})
  wx.uploadFile=o=>{
    uploads.push(o);assert.equal(o.name,"file");assert.equal(o.header.Authorization,"Bearer fixture-token");assert.equal(o.header["X-Account-Id"],"actor")
    const data=o.url.endsWith("/avatar")?{avatar_url:"/api/v1/avatars/mock.jpg"}:o.url.endsWith("/resume")?
      {version:2,resumePdfName:"合成.pdf",resumePdfUrl:"/api/v1/resumes/actor.pdf"}:
      {id:"proof",verify_type:o.formData.verify_type,status:"pending",proof_available:true}
    o.success({statusCode:201,data:JSON.stringify(data)})
  }
  wx.downloadFile=o=>{
    assert.equal(o.header.Authorization,"Bearer fixture-token");assert.equal(o.header["X-Account-Id"],"actor")
    const type=o.url.includes("/resumes/")?"application/pdf":"image/jpeg"
    queueMicrotask(()=>o.success({statusCode:200,tempFilePath:"wxfile://download"}))
    return {onHeadersReceived(cb){cb({header:{"Content-Type":type}})}}
  }
  wx.openDocument=o=>{opened.push(o.fileType);o.success({})}
  wx.previewImage=o=>{opened.push("image");o.success({})}
  return {uploads,opened,removed}
}
test("头像裁剪后独立保存，简历附件按版本替换、鉴权预览及确认删除，草稿保持",async t=>{
  const h=harness(t,p=>{
    if(p==="/me/profile")return tutorProfile()
    if(p==="/profile-options")return profileOptions
    if(p==="/upload/resume?expectedVersion=2")return {resumePdfUrl:null,resumePdfName:null,version:3}
    assert.fail(p)
  })
  signIn(h,"TUTOR");const files=nativeFiles(), page=h.open("profile");await page.onShow()
  enter(page,"displayName","未保存");await page.avatarUpload()
  assert.equal(page.data.avatar,"wxfile://square.jpg");assert.equal(h.session.account.avatar_url,"/api/v1/avatars/mock.jpg")
  await page.switchTab(tap({tab:"resume"}));await page.resume(tap({action:"upload"}))
  assert.deepEqual(files.uploads[1].formData,{expectedVersion:"1"});assert.match(files.uploads[1].filePath,/合成\.pdf$/)
  assert.equal(files.removed.length,1);assert.equal(page.data.profile.version,2)
  await page.previewPdf();assert.deepEqual(files.opened,["pdf"])
  wx.showModal=o=>o.success({confirm:false});await page.resume(tap({action:"remove"}));assert.equal(page.data.profile.version,2)
  wx.showModal=o=>o.success({confirm:true});await page.resume(tap({action:"remove"}))
  assert.equal(page.data.profile.teacher.resumePdfUrl,null);assert.equal(page.data.form.displayName,"未保存");assert.equal(page.data.dirty,true)
})
test("认证卡可重试读取，学籍每次主动同意，技能无需勾选，已提交材料按类型私密预览",async t=>{
  let reads=0
  const h=harness(t,p=>{assert.equal(p,"/verifications");return ++reads===1?new Error("offline"):
    [{id:"old",verify_type:"student_id",status:"rejected",reject_reason:"示例材料不清晰",proof_available:true}]})
  signIn(h,"TUTOR");const files=nativeFiles()
  let def
  global.Component=o=>{def=o};t.after(()=>delete global.Component)
  const module=require.resolve("../dist/components/verifications/index");delete require.cache[module];require(module)
  const component={...def.methods,data:structuredClone(def.data),setData(update){Object.assign(this.data,update)},triggerEvent(){}}
  def.lifetimes.attached.call(component);await new Promise(r=>setImmediate(r));assert.ok(component.data.error)
  await component.load();assert.equal(component.data.cards[0].reason,"示例材料不清晰")
  const school=tap({kind:"student_id"}), skill=tap({kind:"skill_cert"})
  await component.preview(school);assert.deepEqual(files.opened,["image"])
  wx.showActionSheet=o=>o.success({tapIndex:1});await component.choose(school);await component.submit(school)
  assert.equal(files.uploads.length,0)
  component.agree({detail:{value:["yes"]}});await component.submit(school)
  assert.deepEqual(files.uploads[0].formData,{verify_type:"student_id",policiesAccepted:"true"})
  assert.equal(component.data.agreed,false);assert.equal(component.data.cards[0].editable,false)
  wx.showActionSheet=o=>o.success({tapIndex:0});await component.choose(skill);await component.submit(skill)
  assert.deepEqual(files.uploads[1].formData,{verify_type:"skill_cert"})
  assert.equal(component.data.cards[1].status,"审核中");assert.equal(component.data.files.skill_cert,undefined)
  def.lifetimes.detached.call(component)
})

test("需求方深链按身份分流，展示名按读取的版本 PUT，冲突可放弃草稿载入最新",async t=>{
  let saved={displayName:"合成家长",version:3,teacher:null},conflict=true
  const h=harness(t,(p,body)=>{
    assert.equal(p,"/me/profile")
    if(!body)return saved
    assert.deepEqual(Object.keys(body).sort(),["displayName","expectedVersion"])
    if(conflict){conflict=false;saved={...saved,displayName:"最新展示名",version:4};return {statusCode:409,data:{code:"VERSION_CONFLICT"}}}
    assert.equal(body.expectedVersion,4);return saved={...saved,displayName:body.displayName,version:5}
  })
  signIn(h,"REQUESTER");const page=h.open("profile",{section:"verifications"});await page.onShow()
  assert.equal(page.data.tab,"basic")
  enter(page,"displayName","草稿");await page.save();await page.readLatest();page.resolveConflict(tap({keep:"no"}))
  assert.equal(page.data.dirty,false);assert.equal(page.data.form.displayName,"最新展示名")
  enter(page,"displayName","确认过的名称");await page.save()
  assert.equal(h.calls.at(-1).method,"PUT");assert.equal(page.data.dirty,false);assert.equal(saved.displayName,"确认过的名称")
})
