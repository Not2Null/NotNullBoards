// A network that lets pages through but not WebSocket: the board says so, changes are still saved, and trying again helps.
import { addTask, call, check, makeAll, openPage, playwright, report, shot } from './lib.mjs';

const pw = await playwright();
const results = [];
const { browser, context, page, problems } = await openPage(pw);
const other = await context.newPage(); // the same person where nothing is blocked

// The handshake goes to an address without a socket, as with a proxy that doesn't pass it on.
await page.addInitScript(() => {
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    constructor(url, protocols) {
      super(sessionStorage.getItem('open') ? url : String(url).replace('/socket.io/', '/no-socket-here/'), protocols);
    }
  };
});
// The browser reports each failed handshake on the console; that is what this test causes.
const real = () => problems.filter((p) => !/no-socket-here/.test(p));

const a = await makeAll(page, ['Water the plants']);
await page.goto(a.url);
const notice = page.getByRole('status').filter({ hasText: 'blocks live updates' });
await notice.waitFor({ timeout: 20000 });
check(results, 'the board says that live updates are blocked, not that it is offline', (await page.getByText(/^Offline/).count()) === 0);
await shot(page, 'blocked');

await addTask(page, 'To do', 'Made while blocked');
await other.goto(a.url);
await other.getByRole('button', { name: /^Task \d+: Made while blocked$/ }).waitFor({ timeout: 10000 });
check(results, 'a change is saved all the same', true);

await call(other, 'POST', `/lists/${a.list}/tasks`, { title: 'By somebody else' });
await page.waitForTimeout(500);
const unseen = (await page.getByText('By somebody else').count()) === 0;
await notice.getByRole('button', { name: 'Try again' }).click();
await page.getByText('By somebody else').waitFor({ timeout: 10000 });
check(results, 'Try again fetches what others did, also while it is still blocked', unseen && (await notice.count()) === 1);

await page.evaluate(() => sessionStorage.setItem('open', '1'));
await notice.getByRole('button', { name: 'Try again' }).click();
await page.getByText('Live', { exact: true }).waitFor({ timeout: 10000 });
check(results, 'once the way is free the board is live and the message goes', (await notice.count()) === 0);
await call(other, 'POST', `/lists/${a.list}/tasks`, { title: 'Live again' });
await page.getByText('Live again').waitFor({ timeout: 5000 });
check(results, 'changes arrive by themselves again', true);

report(results, real());
await browser.close();