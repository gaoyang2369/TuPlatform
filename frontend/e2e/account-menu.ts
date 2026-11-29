import type { Page } from "@playwright/test";

export function accountMenuTrigger(page: Page) {
  return page.getByRole("banner").getByRole("button", { name: /^账号菜单：/ });
}

export async function chooseAccountAction(page: Page, name: string) {
  await accountMenuTrigger(page).click();
  await page.getByRole("dialog", { name: /^账号菜单：/ }).getByRole("button", { name, exact: true }).click();
}
