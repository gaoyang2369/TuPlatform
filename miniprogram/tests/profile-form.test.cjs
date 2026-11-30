const { test } = require("node:test")
const assert = require("node:assert/strict")
const { profileForm, profilePayload, previewTeacher, validateProfile, visibilityError, validateFile,
  reconcileForm, fieldTab, emptyCase, styles } = require("../dist/utils/profile-form")
const { contactsForm, contactsError, contactsDirty, contactsPayload, reconcileContacts } = require("../dist/utils/contacts-form")

const options = { categoryCodes: ["DRAWING"], serviceModes: ["ONLINE", "OFFLINE"], areaCodes: ["PS_PINGSHAN"] }
const record = { displayName: "合成老师", version: 7, avatar_url: null, teacher: {
  categoryCodes: ["DRAWING"], serviceModes: ["ONLINE"], areaCodes: [], introduction: "示例课程",
  teachGrades: ["初中"], teachSubjects: ["绘画"], teachingStyleTags: [], trialPolicy: "暂不支持试课",
  casesJson: [{ student_grade: "初中", focus: "示例内容", outcome: "示例变化" }], public: false, resumePdfName: "教学.pdf"
} }
test("本人资料双角色载荷只提交可编辑字段，预览使用独立的草稿", () => {
  const f = profileForm(record)
  f.subjectsText = " 水彩，素描、速写 "
  f.casesJson[0].focus = "草稿案例"
  f.displayName = "未保存展示名"
  assert.deepEqual(profilePayload("REQUESTER", f, 7), {displayName:"未保存展示名", expectedVersion:7})
  const body = profilePayload("TUTOR", f, 7)
  assert.deepEqual(body.teachSubjects, ["水彩","素描","速写"])
  for (const key of ["subjectsText","gradesText","public","version","resumePdfName","is_school_verified","account"]) assert.ok(!(key in body))
  const preview = previewTeacher("owner", record, f)
  assert.equal(preview.displayName, f.displayName)
  assert.equal(preview.casesJson[0].focus,"草稿案例"); assert.equal(record.teacher.casesJson[0].focus,"示例内容")
  assert.deepEqual(validateProfile("TUTOR",f,true,options),{})
  assert.deepEqual(profileForm().casesJson, [emptyCase()])
})
test("草稿与公开分别校验必填项，中文字符按码点计数", () => {
  const f = {...profileForm(record), displayName:"", introduction:"", categoryCodes:[], serviceModes:[]}
  assert.deepEqual(validateProfile("TUTOR",f,false,options),{})
  assert.deepEqual(Object.keys(validateProfile("TUTOR",f,true,options)).sort(),["displayName","introduction","categoryCodes","serviceModes"].sort())
  assert.ok(validateProfile("TUTOR",{...f,serviceModes:["OFFLINE"]},true,options).areaCodes)
  assert.ok(validateProfile("TUTOR",{...f,categoryCodes:["UNKNOWN"]},false,options).categoryCodes)
  assert.ok(validateProfile("REQUESTER",{...f,displayName:"　"}).displayName)
  assert.deepEqual(validateProfile("REQUESTER",{...f,displayName:"🎨".repeat(30)}),{})
  assert.ok(validateProfile("REQUESTER",{...f,displayName:"🎨".repeat(31)}).displayName)
  assert.ok(validateProfile("TUTOR",{...f,availabilityText:"绘".repeat(301),introduction:"画".repeat(1001)}).availabilityText)
})
test("案例、风格、年级、试课与精确金额校验定位到对应栏目", () => {
  const f = profileForm(record)
  for (const [key,value,field,tab] of [
    ["casesJson",[], "casesJson","resume"],["casesJson",[emptyCase()],"casesJson","resume"],
    ["casesJson",Array(4).fill(record.teacher.casesJson[0]),"casesJson","resume"],
    ["teachingStyleTags",styles.slice(0,4),"teachingStyleTags","resume"],
    ["gradesText","初中、初中","teachGrades","basic"],["subjectsText","绘".repeat(41),"teachSubjects","basic"],
    ["trialPolicy","未知","trialPolicy","basic"],["priceMin","0.001","priceMax","basic"]
  ]) {
    assert.ok(validateProfile("TUTOR",{...f,[key]:value})[field],key)
    assert.equal(fieldTab(field),tab)
  }
  assert.equal(fieldTab("casesJson[0].outcome"),"resume")
  for(const [lo,hi,ok] of [["","",true],["1","",false],["","1",false],["1","0",false],
    ["999999999999.98","999999999999.99",true],["999999999999.99","999999999999.98",false]]) {
    assert.equal(!validateProfile("TUTOR",{...f,priceMin:lo,priceMax:hi}).priceMax,ok)
  }
})
test("冲突核对保留本地改动，未编辑的字段采用新版本，也可以全部载入", () => {
  const base=profileForm(record), local={...base,displayName:"手头输入"}, latest={...base,displayName:"另一页",yearsExp:"新版经验"}
  assert.deepEqual(reconcileForm(base,local,latest,true),{...latest,displayName:local.displayName})
  assert.deepEqual(reconcileForm(base,local,latest,false),latest)
  assert.equal(visibilityError(record,false,false,true),"")
  assert.ok(visibilityError(record,true,false,true));assert.ok(visibilityError(record,false,true,true))
  assert.ok(visibilityError(record,false,false,false))
  assert.equal(visibilityError({...record,teacher:{...record.teacher,public:true}},true,false,false),"")
  assert.ok(visibilityError({...record,teacher:null},false,false,true))
})
test("头像限 2 MiB，简历和认证限 5 MiB，空文件、伪后缀、格式不匹配均拒绝", () => {
  for(const [kind,limit,valid,invalid] of [
    ["avatar",2,["a.JPEG","a.png","a.webp"],["a.pdf","a.jpg.exe"]],
    ["resume",5,["示例.PDF"],["a.jpg","a.pdf.exe"]],
    ["verification",5,["a.pdf","a.jpg","a.webp","a.png"],["a.gif","a.docx"]]
  ]) {
    for(const name of valid) {
      assert.equal(validateFile(kind,name,limit*1024*1024),"")
      for(const size of [0,NaN,limit*1024*1024+1]) assert.ok(validateFile(kind,name,size))
    }
    for(const name of invalid) assert.ok(validateFile(kind,name,10))
  }
})
test("联系方式双字段均可空，变更才标脏，格式和 409 核对保留同意边界", () => {
  const base={version:2,phone:null,wechat:"示例"}, f=contactsForm(base)
  assert.equal(contactsDirty(f,base),false)
  assert.equal(contactsDirty({...f,wechat:""},base),true)
  assert.deepEqual(contactsPayload(contactsForm(),2),{expectedVersion:2,phone:null,wechat:null})
  assert.equal(contactsError({phone:"10000000000",wechat:"🎨".repeat(64)}),"")
  for(const phone of ["+8610000000000","80000000000","1"," 10000000000"]) assert.ok(contactsError({phone,wechat:""}))
  for(const wechat of ["a b","a\nb","a\u200Bb","a\u0000","🎨".repeat(65)]) assert.ok(contactsError({phone:"",wechat}))
  const latest={version:3,phone:"10000000000",wechat:"新版"}, draft={...f,wechat:""}
  assert.deepEqual(reconcileContacts(base,draft,latest,true),{phone:latest.phone,wechat:""})
  assert.deepEqual(reconcileContacts(base,draft,latest,false),contactsForm(latest))
})
