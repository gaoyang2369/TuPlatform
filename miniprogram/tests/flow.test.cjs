const { test } = require("node:test")
const assert = require("node:assert/strict")
const { afterLogin, readRedirect, pages, tabs } = require("../dist/utils/auth-flow")
const { resetFilters, listPath, selectedCounts, mergePage, nextPage, matchesFilters } = require("../dist/utils/discovery")
const { IntentAttempt, intentBody, publicProfileVersion, shareCard } = require("../dist/utils/match-composer")
const { ApiFailure } = require("../dist/utils/api")
const { teacherView, requestView } = require("../dist/utils/listing-display")

test("身份、分享回跳及角色导航只使用注册的内部页面", () => {
  const target = pages.teacher + "?id=fixture&shared=1"
  assert.equal(afterLogin(null,target),pages.identity+"?redirect="+encodeURIComponent(target))
  assert.equal(readRedirect(encodeURIComponent(target)),target)
  assert.equal(afterLogin("REQUESTER",target),target)
  assert.equal(afterLogin("TUTOR",target),target)
  for (const invalid of ["https://example.invalid","//pages/login/index","/pages/../login/index","%","/pages/login/index",target+"&redirect=evil"]) {
    assert.equal(readRedirect(invalid),"")
    assert.equal(afterLogin("REQUESTER",invalid),pages.teachers)
  }
  for (const target of [pages.teachers,pages.mine,pages.teacher+"?id=sample"]) assert.equal(afterLogin("TUTOR",target),pages.requests)
  assert.deepEqual(tabs("TUTOR").map(x=>x.url),[pages.requests,pages.matches,pages.profile])
  assert.deepEqual(tabs("REQUESTER").map(x=>x.url),[pages.teachers,pages.mine,pages.matches,pages.profile])
  assert.deepEqual(tabs(""),[])
})
test("筛选序列化区分服务端单选字段与客户端多选交集", () => {
  const f=resetFilters()
  Object.assign(f,{category:"DRAWING",area:["A"],mode:["OFFLINE"],price:["under100"],grade:" 初一 ",subject:"A&B",trialOnly:true,verifiedOnly:true})
  const teacher=new URL(listPath("teachers",f,"featured:a"),"https://test.invalid")
  assert.deepEqual(Object.fromEntries(teacher.searchParams),{categoryCode:"DRAWING",areaCode:"A",serviceMode:"OFFLINE",grade:"初一",subject:"A&B",trial_only:"true",verified_only:"true",cursor:"featured:a"})
  assert.equal(selectedCounts(f).total,8)
  assert.equal(new URL(listPath("requests",f,null),"https://test.invalid").searchParams.get("districtCode"),"A")
  f.area.push("B"); f.mode.push("ONLINE")
  assert.doesNotMatch(listPath("requests",f,null),/districtCode|serviceMode|trial_only|verified_only/)
  assert.equal(matchesFilters("teachers",f,{areaCodes:["A"],serviceModes:["ONLINE"],priceMin:100,priceMax:150}),false)
  assert.equal(matchesFilters("teachers",f,{areaCodes:["B"],serviceModes:["ONLINE"],priceMin:99,priceMax:120}),true)
  assert.equal(matchesFilters("requests",f,{districtCode:"C",serviceMode:"ONLINE",budgetMin:10,budgetMax:20}),false)
  f.price=["negotiable"]
  assert.equal(matchesFilters("teachers",f,{areaCodes:["A"],serviceModes:["OFFLINE"],priceMin:null,priceMax:null}),true)
  assert.equal(selectedCounts(resetFilters()).total,0)
})
test("价格筛选跳过空页，追加去重，刷新从空列表重新合并", async () => {
  const f={...resetFilters(),price:["200plus"]}
  const paths=[]
  const page=await nextPage("requests",f,null,async path=>{
    paths.push(path)
    return paths.length === 1 ? {items:[{id:"a",budgetMin:"20",budgetMax:"99"}],nextCursor:"next"} :
      {items:[{id:"b",budgetMin:"170",budgetMax:"200"}],nextCursor:null}
  },()=>true)
  assert.deepEqual(paths,["/public/requests","/public/requests?cursor=next"])
  assert.equal(page.nextCursor,null)
  assert.deepEqual(mergePage([{id:"b"}],page.items),[{id:"b"}])
  assert.deepEqual(mergePage([],page.items),page.items)
  const cancelled=await nextPage("requests",f,null,async()=>({items:[],nextCursor:"next"}),()=>false)
  assert.deepEqual(cancelled,{items:[],nextCursor:null})
})
test("两类意向固定本人资料与联系版本，允许未填写联系方式", () => {
  const contacts={version:0,phone:null,wechat:null}
  const direct={kind:"DIRECT_INVITATION",tutorUserId:"t",expectedTeacherProfileVersion:4,introduction:" 请教周末安排 "}
  assert.deepEqual(intentBody("REQUESTER",direct,contacts),{...direct,introduction:"请教周末安排",contactExchange:{agree:true,expectedVersion:0}})
  const application={kind:"APPLICATION",requestId:"r",expectedSubmissionId:"s",expectedTeacherProfileVersion:3}
  assert.deepEqual(intentBody("TUTOR",application,{...contacts,version:1}),{...application,contactExchange:{agree:true,expectedVersion:1}})
  assert.throws(()=>intentBody("TUTOR",direct,contacts))
  assert.throws(()=>intentBody("REQUESTER",{...direct,introduction:"字".repeat(501)},contacts))
  assert.throws(()=>intentBody("TUTOR",{...application,expectedSubmissionId:""},contacts))
  assert.throws(()=>intentBody("REQUESTER",direct,{version:-1}))
  assert.throws(()=>publicProfileVersion({teacher:{public:false}}))
  assert.equal(publicProfileVersion({version:6,teacher:{public:true}}),6)
})
test("未知回执锁定同一键及内容，明确业务失败后可以重新核对", async () => {
  for (const err of [new ApiFailure(0,"NETWORK_ERROR","断线"),new ApiFailure(503,"UNAVAILABLE","稍后重试"),new ApiFailure(200,"INVALID_RESPONSE","回执无效"),null]) {
    const attempt=new IntentAttempt(), writes=[]
    const build=()=>({contactExchange:{agree:true,expectedVersion:1}})
    const key=async()=>"first"
    await assert.rejects(attempt.send(build,key,async(body,k)=>{writes.push([body,k]); if(err) throw err; return {}}))
    assert.equal(attempt.unknown,true)
    const id=await attempt.send(assert.fail,assert.fail,async(body,k)=>{writes.push([body,k]);return {match:{id:"match"}}})
    assert.deepEqual(writes[1],writes[0]); assert.equal(id,"match"); assert.equal(attempt.unknown,false)
    await assert.rejects(attempt.send(build,key,async()=>{throw new ApiFailure(409,"CONTACTS_CHANGED","重新核对")}))
    assert.equal(attempt.unknown,false)
  }
})
test("卡片价格、教学方向、街道与经历去重，分享只包含公开导航信息", () => {
  const t=teacherView({id:"t",displayName:"示例老师",categoryCodes:["DRAWING"],areaCodes:["PS_PINGSHAN"],serviceModes:["ONLINE"],
    teachSubjects:["绘画"],yearsExp:"两年",introduction:"教学方向：绘画\n教学经历：两年",priceMin:"80.00",priceMax:"80",trialPolicy:"免费沟通"})
  assert.equal(t.rate,"¥80"); assert.equal(t.trial,"可试聊"); assert.equal(t.experience,""); assert.doesNotMatch(t.metadata,/绘画/)
  assert.equal(requestView({id:"r",street:"坪山街道",area_hint:"坪山片区",serviceMode:"OFFLINE"}).metadata,"坪山街道 · 线下")
  assert.deepEqual(shareCard(true,"t",t.title,t.direction),{title:"示例老师 · 绘画 - 邻课坪山",path:pages.teacher+"?id=t&shared=1",imageUrl:"/assets/share.png"})
  assert.equal(shareCard(false,"r","周末学画").path,pages.request+"?id=r")
})
