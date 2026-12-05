// Helper for the browser suites: passes the parent gate wherever the flow shows it.
// A new family creates the code twice and picks a recovery question; an existing code
// is typed once and may be followed by the optional question. The Face ID offer only
// appears where the browser has a platform authenticator, so it is declined if shown.
export const PARENT_CODE = "2580";
export const PARENT_ANSWER = "Астана";

const exact = name => ({ name, exact: true });

async function typeCode(page, code) {
  const pad = page.getByRole("group", exact("Цифры кода"));
  for (const digit of code) await pad.getByRole("button", exact(digit)).click();
}

/** `after` is a locator that is visible once the gate is passed. */
export async function passParentGate(page, after, { code = PARENT_CODE, answer = PARENT_ANSWER } = {}) {
  const create = page.getByRole("heading", exact("Придумайте родительский код"));
  const enter = page.getByRole("heading", exact("Родительский код"));
  await create.or(enter).first().waitFor();
  const creating = await create.isVisible();
  await typeCode(page, code);
  if (creating) {
    await page.getByRole("heading", exact("Повторите код")).waitFor();
    await typeCode(page, code);
  }
  const question = page.getByRole("heading", exact("Если забудете код"));
  const face = page.getByRole("heading", exact("Открывать по Face ID?"));
  await question.or(face).or(after).first().waitFor();
  if (await question.isVisible()) {
    await page.getByRole("button", exact("Город, где вы родились")).click();
    await page.getByLabel("Ответ", { exact: true }).fill(answer);
    await page.getByRole("button", exact("Сохранить")).click();
    await face.or(after).first().waitFor();
  }
  if (await face.isVisible()) await page.getByRole("button", exact("Не сейчас")).click();
  await after.first().waitFor();
}
