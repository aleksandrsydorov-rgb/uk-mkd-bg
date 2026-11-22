import {
  buildInviteAbsoluteUrl,
  isPublicInviteUrl,
} from '../src/lib/publicAppUrl';
import {
  renderTransactionalEmail,
  validateRenderedTemplate,
} from '../src/lib/email/templates';

const results: Array<{ id: string; status: string; detail: string }> = [];
function record(id: string, status: string, detail: string) {
  results.push({ id, status, detail });
}

const token = 'test-token-abc';
const local = buildInviteAbsoluteUrl(token, { NEXT_PUBLIC_SITE_URL: undefined }, 'http://127.0.0.1:3078');
const prod = buildInviteAbsoluteUrl(
  token,
  { NEXT_PUBLIC_SITE_URL: 'https://amadeus11.online' },
  null,
);

record(
  'url_localhost_not_public',
  isPublicInviteUrl(local) === false ? 'PASS' : 'FAIL',
  local.replace(/token=[^&]+/i, 'token=…'),
);
record(
  'url_site_public_invite',
  isPublicInviteUrl(prod) && prod.startsWith('https://amadeus11.online/auth/invite?token=')
    ? 'PASS'
    : 'FAIL',
  'https://amadeus11.online/auth/invite',
);
record(
  'url_login_page_rejected',
  isPublicInviteUrl('https://amadeus11.online/login') === false &&
    isPublicInviteUrl('https://amadeus11.online/auth/invite') === false
    ? 'PASS'
    : 'FAIL',
  '',
);

const ok = renderTransactionalEmail({
  templateKey: 'pb1_property_invite',
  locale: 'ru',
  payload: { invite_link: prod, apartment: '1' },
  complexName: 'AMADEUS 11',
});
const bad = renderTransactionalEmail({
  templateKey: 'pb1_property_invite',
  locale: 'ru',
  payload: { apartment: '1' },
  complexName: 'AMADEUS 11',
});

record(
  'render_has_button_and_url',
  /Принять приглашение/.test(ok.html) &&
    ok.html.includes(prod) &&
    ok.text.includes(prod) &&
    validateRenderedTemplate(ok).ok
    ? 'PASS'
    : 'FAIL',
  `cta=${/Принять приглашение/.test(ok.html)} urlInHtml=${ok.html.includes('amadeus11.online/auth/invite')}`,
);
record(
  'render_missing_link_fails_closed',
  validateRenderedTemplate(bad).ok === false &&
    (validateRenderedTemplate(bad).reason || '').includes('invite_link')
    ? 'PASS'
    : 'FAIL',
  JSON.stringify(validateRenderedTemplate(bad)),
);
record(
  'render_no_cta_without_link',
  !/href=/.test(bad.html) ? 'PASS' : 'FAIL',
  '',
);

const report = {
  rootCause:
    'Without NEXT_PUBLIC_SITE_URL, buildInviteAbsoluteUrl defaulted to http://localhost:3000; emailCoreNotifyPb1Invite nulled invite_link but still enqueued; CTA HTML only renders when invite_link is set, while body text still told the user to open the link.',
  destinationWithoutToken: 'https://amadeus11.online/auth/invite',
  results,
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
  note: 'No email sent to real owners.',
};

for (const r of results) {
  console.error(`${r.status.padEnd(7)} ${r.id} — ${r.detail}`);
}
console.log(JSON.stringify(report));
