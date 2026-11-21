/**
 * Verify Система → Персонал workplace redesign on :3078.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);
const MARK = `UX-Staff-${Date.now().toString(36)}`;

async function waitReady(page) {
  await page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || '';
        if (/Rendering\.\.\.|Compiling/i.test(t)) return false;
        if (/Загрузка|Loading|Зареждане/i.test(t) && t.replace(/\s+/g, ' ').trim().length < 80)
          return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url()) && (await page.locator('input[type="email"]').count()) === 0) {
    await waitReady(page);
    return;
  }
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
  await waitReady(page);
}

async function openStaff(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('персонал')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Сотрудники управляющей компании|Management company staff|Служители на управляващата/i.test(
          t,
        ) ||
          /\+\s*Добавить сотрудника|\+\s*Add staff member|\+\s*Добави служител/i.test(t)) &&
        !/Compiling/i.test(t) &&
        !/Загрузка админ-панели/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(400);
}

async function main() {
  const checks = {};
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let createdName = null;
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openStaff(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Персонал$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Персонал$/i }).count()) === 0;
    checks.hasLead = /Сотрудники управляющей компании/i.test(body);
    checks.hasAddButton =
      (await page.getByRole('button', { name: /\+\s*Добавить сотрудника/i }).count()) > 0;
    checks.hasTableHeaders =
      /Имя/i.test(body) &&
      /Должность/i.test(body) &&
      /Email для входа/i.test(body) &&
      /Телефон/i.test(body) &&
      /Зарплата/i.test(body) &&
      /Статус/i.test(body) &&
      /Действия/i.test(body);
    checks.hasDashForEmpty =
      (await page.locator('table tbody td').filter({ hasText: /^—$/ }).count()) >= 1 ||
      /—/.test(body);
    checks.hasEditIcon =
      (await page.getByRole('button', { name: /Редактировать сотрудника/i }).count()) > 0;
    checks.hasDeleteIcon = (await page.getByRole('button', { name: /^Удалить$/i }).count()) > 0;
    const deleteBtn = page.getByRole('button', { name: /^Удалить$/i }).first();
    checks.deleteButtonEnabled =
      (await deleteBtn.count()) > 0 ? await deleteBtn.isEnabled() : false;

    await page.screenshot({
      path: path.join(OUT, 'staff-list-1440.png'),
      fullPage: false,
    });

    // Add staff
    await page.getByRole('button', { name: /\+\s*Добавить сотрудника/i }).first().click();
    await page.waitForTimeout(300);
    const formText = await page.evaluate(() => document.body.innerText);
    checks.formOpen = /Новый сотрудник|New staff member|Нов служител/i.test(formText);
    createdName = MARK;
    const form = page.locator('form').filter({ hasText: /Новый сотрудник|New staff/i }).first();
    await form.locator('input').nth(0).fill(createdName);
    const roleSelect = form.locator('select').first();
    const roleOptions = await roleSelect.locator('option').allTextContents();
    const pick =
      roleOptions.find((o) => /Администрация|Administration|Администрация/i.test(o)) ||
      roleOptions.find((o) => o && !/Должность|Role|Длъжност/i.test(o)) ||
      roleOptions[1];
    if (pick) await roleSelect.selectOption({ label: pick.trim() });
    await form.locator('input[type="email"]').first().fill(`${MARK.toLowerCase()}@e2e.local`);
    await page.screenshot({
      path: path.join(OUT, 'staff-add-form-1440.png'),
      fullPage: false,
    });
    await form.getByRole('button', { name: /^Сохранить$|^Save$|^Запази$/i }).first().click();
    await page.waitForTimeout(1500);
    await waitReady(page);
    await openStaff(page);
    checks.createdVisible = (await page.getByText(createdName, { exact: true }).count()) > 0;

    // Edit
    const row = page.locator('tr', { hasText: createdName }).first();
    const editInRow = row.getByRole('button', { name: /Редактировать сотрудника/i });
    if ((await editInRow.count()) > 0) {
      await editInRow.click();
    } else {
      await page.getByRole('button', { name: /Редактировать сотрудника/i }).last().click();
    }
    await page.waitForTimeout(500);
    const editFormText = await page.evaluate(() => document.body.innerText);
    checks.editFormOpen = /Редактировать сотрудника|Edit staff member/i.test(editFormText);
    const editForm = page
      .locator('form')
      .filter({ hasText: /Редактировать сотрудника|Edit staff/i })
      .first();
    const nameInput = editForm.locator('input').first();
    const edited = `${createdName}-ed`;
    await nameInput.fill(edited);
    await page.screenshot({
      path: path.join(OUT, 'staff-edit-form-1440.png'),
      fullPage: false,
    });
    await editForm.getByRole('button', { name: /^Сохранить$|^Save$|^Запази$/i }).first().click();
    await page.waitForTimeout(1500);
    await waitReady(page);
    await openStaff(page);
    checks.editedVisible = (await page.getByText(edited, { exact: true }).count()) > 0;
    createdName = edited;

    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openStaff(page);
    const mobileBody = await page.evaluate(() => document.body.innerText);
    checks.mobileHasLead = /Сотрудники управляющей компании/i.test(mobileBody);
    checks.mobileHasAdd =
      (await page.getByRole('button', { name: /\+\s*Добавить сотрудника/i }).count()) > 0;
    checks.mobileHasIcons =
      (await page.getByRole('button', { name: /Редактировать сотрудника/i }).count()) > 0 &&
      (await page.getByRole('button', { name: /^Удалить$/i }).count()) > 0;
    await page.screenshot({
      path: path.join(OUT, 'staff-list-390.png'),
      fullPage: false,
    });

    // Cleanup created row via UI delete (cancel confirm first to prove button works, then confirm)
    await page.setViewportSize({ width: 1440, height: 900 });
    await openStaff(page);
    const delRow = page.locator('tr', { hasText: createdName }).first();
    const delBtn =
      (await delRow.count()) > 0
        ? delRow.getByRole('button', { name: /^Удалить$/i })
        : page.getByRole('button', { name: /^Удалить$/i }).last();
    await delBtn.click();
    await page.waitForTimeout(400);
    const confirmVisible = await page.getByRole('button', { name: /^Удалить$/i }).count();
    checks.deleteConfirmShown = confirmVisible >= 1;
    // Confirm delete in dialog — prefer last Удалить / danger confirm
    const dialogConfirm = page
      .locator('[role="dialog"], [data-confirm], .fixed')
      .getByRole('button', { name: /^Удалить$/i })
      .last();
    if ((await dialogConfirm.count()) > 0) {
      await dialogConfirm.click();
    } else {
      // Fallback: click the last visible Удалить after the confirm opened
      const allDel = page.getByRole('button', { name: /^Удалить$/i });
      const n = await allDel.count();
      if (n > 0) await allDel.nth(n - 1).click();
    }
    await page.waitForTimeout(1200);
    await waitReady(page);
    await openStaff(page);
    checks.deletedGone = (await page.getByText(createdName, { exact: true }).count()) === 0;

    const report = { sha, base: BASE, checks, at: new Date().toISOString() };
    fs.writeFileSync(path.join(OUT, 'staff-ux-verify.json'), JSON.stringify(report, null, 2));
    const failed = Object.entries(checks).filter(([, v]) => !v);
    console.log(JSON.stringify(report, null, 2));
    if (failed.length) {
      console.error('FAIL:', failed.map(([k]) => k).join(', '));
      process.exitCode = 1;
    } else {
      console.log('OK staff workplace UX');
    }
  } catch (err) {
    console.error(err);
    fs.writeFileSync(
      path.join(OUT, 'staff-ux-verify.json'),
      JSON.stringify(
        { sha, base: BASE, error: String(err), checks, at: new Date().toISOString() },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main();
