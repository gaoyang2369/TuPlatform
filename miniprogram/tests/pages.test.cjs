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
  for (const name of ["matches","match-detail","match-reviews","my-requests","request-editor"]) assert.ok(app.pages.includes("pages/"+name+"/index"),name)
  for (const p of [...app.pages,...Object.values(app.usingComponents).map(p=>p.slice(1))]) {
    for (const ext of ["json","wxml","ts"]) assert.ok(fs.existsSync(path.join(root,p+"."+ext)),p+"."+ext)
    const source=fs.readFileSync(path.join(root,p+".wxml"),"utf8")
    for(const [,file] of source.matchAll(/<(?:include|import) src="([^"]+)"/g)) assert.ok(fs.existsSync(path.resolve(root,path.dirname(p),file)))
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
  await profile.saveContacts();assert.equal(profile.data.dirty,false);profile.onHide()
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
