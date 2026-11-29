import { chooseAccountAction } from "./account-menu";
import { sampleResume } from "./resume-fixture";
import { test, expect } from "@playwright/test";
import path from "node:path";

for (const identity of ["REQUESTER", "TUTOR"] as const) {
  test(`${identity} 保存失败保留输入，未公开老师保存后留在资料，需求方进入发现`, async ({ page }, testInfo) => {
    const tutor = identity === "TUTOR";
    const target = tutor ? "浏览需求" : "发现老师";
    const profilePath = tutor ? "/me/teacher-profile" : "/me/profile";
    const teacher = tutor ? { ...sampleResume, categoryCodes: [], serviceModes: [], areaCodes: [], introduction: "", priceMin: null, priceMax: null, availabilityText: "", public: false, version: 0 } : null;
    let saved = { displayName: "原展示名", version: 0, teacher };
    let failSave = true;
    let published = 0;
    await page.route("**/api/v1/**", async route => {
      const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.replace("/api/v1", "");
      if (endpoint.endsWith("/publish")) published++;
      if (endpoint === "/me") return route.fulfill({ json: { id: "00000000-0000-4000-8000-000000000004", account: "profile_test", email: "profile@example.invalid", emailVerified: true, businessIdentity: identity, operatorGranted: false, profileVersion: saved.version } });
      if (endpoint === profilePath && request.method() !== "GET") {
        if (failSave) return route.fulfill({ status: 503, json: { code: "SAVE_FAILED", message: "暂时无法保存，请重试。" } });
        const body = request.postDataJSON();
        expect(body.expectedVersion).toBe(0);
        if (tutor) expect(body.casesJson[0].focus).toBe("更新后的案例");
        saved = { ...saved, displayName: body.displayName, version: 1 };
        return route.fulfill({ json: saved });
      }
      if (endpoint === "/me/profile") return route.fulfill({ json: saved });
      if (endpoint === "/verifications") return route.fulfill({ json: [] });
      if (endpoint === "/profile-options") return route.fulfill({ json: { categoryCodes: [], serviceModes: [], areaCodes: [] } });
      if (endpoint === "/publishing-options") return route.fulfill({ json: { categories: [], streets: [], serviceModes: [] } });
      if (endpoint === "/teachers" || endpoint === "/public/requests") return route.fulfill({ json: { items: [], nextCursor: null } });
      if (endpoint === "/auth/csrf") return route.fulfill({ json: { token: "mock-csrf", headerName: "X-XSRF-TOKEN" } });
      return route.fulfill({ status: 404, json: { message: "Unexpected test endpoint" } });
    });
    await page.goto(tutor ? "/?section=verifications" : "/?view=profile");
    const sections = page.getByRole("navigation", { name: "个人资料栏目" });
    await expect(sections.getByRole("button")).toHaveCount(tutor ? 4 : 2);
    if (tutor) {
      await expect(sections.getByRole("button", { name: "学籍认证" })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("heading", {name:"本校学籍与资质认证"})).toBeFocused();
      await sections.getByRole("button", {name:"基本资料"}).click();
    }
    const navigation = page.getByRole("navigation", { name: "主要任务" });
    const profileTab = page.getByRole("navigation", { name: "个人资料栏目" }).getByRole("button", { name: "基本资料", exact: true });
    await expect(profileTab).toHaveAttribute("aria-current", "page");
    await page.locator("#field-displayName").fill("修改后的展示名");
    if (tutor) {
      const resumeTab = sections.getByRole("button", { name: "案例与简历" });
      await resumeTab.click();
      await page.getByLabel("辅导内容").fill("更新后的案例");
      await sections.getByRole("button", { name: "学籍认证" }).click();
      await resumeTab.click();
      await expect(page.getByLabel("辅导内容")).toHaveValue("更新后的案例");
      await profileTab.click();
      await expect(page.locator("#field-displayName")).toHaveValue("修改后的展示名");
      await page.route("**/api/v1/me/teacher-profile", route => route.fulfill({ status: 422, json: {
        message: "请核对资料", fieldErrors: { casesJson: "请核对辅导案例", displayName: "请核对展示名" },
      } }), { times: 1 });
      await page.getByRole("button", { name: "保存资料" }).click();
      await expect(resumeTab).toHaveAttribute("aria-current", "page");
      await expect(page.getByLabel("学生年级")).toBeFocused();
      await page.getByRole("list", {name:"填写错误"}).getByRole("link", {name:"请核对展示名"}).click();
      await expect(page.locator("#field-displayName")).toBeFocused();
    }
    await page.getByRole("button", { name: "保存资料", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("暂时无法保存");
    await expect(page.locator("#field-displayName")).toHaveValue("修改后的展示名");
    await expect(profileTab).toHaveAttribute("aria-current", "page");
    failSave = false;
    await page.getByRole("button", { name: "保存资料", exact: true }).click();
    if(tutor) { await expect(page.getByRole("button",{name:"预览并公开",exact:true})).toBeEnabled(); } else {
      await expect(page.getByRole("heading", { name: target, exact: true })).toBeVisible();
      await expect(navigation.getByRole("button", { name: target, exact: true })).toHaveAttribute("aria-current", "page");
    }
    await expect(page.locator(".feedback-toast").getByRole("status")).toContainText("资料已保存");
    expect(published).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const button = navigation.getByRole("button", { name: target, exact: true });
    expect(await button.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: path.resolve(import.meta.dirname, `../../.tools/profile-navigation/${identity}-${testInfo.project.name}.png`), fullPage: true });
    await chooseAccountAction(page, "个人资料");
    await expect(page.locator("#field-displayName")).toHaveValue("修改后的展示名");
    if (tutor) await expect(page.getByRole("button", { name: "预览并公开", exact: true })).toBeEnabled();
  });
}
