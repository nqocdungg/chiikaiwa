/* global open, __ENV */
import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Rate } from 'k6/metrics';
import { vu } from 'k6/execution';

const users = JSON.parse(open('/accounts/users.json'));
const balanced = __ENV.MODE === 'balanced';
const base = balanced ? 'http://proxy' : 'http://api1:3000';
const failures = new Rate('errors');
const mismatches = new Counter('wrong_account');
const api1 = new Counter('api1');
const api2 = new Counter('api2');
export const options = {
  maxRedirects: 0,
  thresholds: {
    errors: ['rate<0.01'],
    wrong_account: ['count==0'],
    http_req_duration: ['p(95)<=2000'],
    api1: ['count>0'],
    api2: [balanced ? 'count>0' : 'count==0'],
  },
};
export default function () {
  const user = users[vu.idInTest - 1];
  for (const route of ['auth/me', 'topics', 'me/saved-items']) {
    const r = http.get(base + '/api/v1/' + route, {
      headers: { Cookie: 'ck_session=' + user.token },
      timeout: '5s',
    });
    const id = r.headers['X-Bench-Instance'];
    api1.add(Number(id === 'api1'));
    api2.add(Number(id === 'api2'));
    let ok;
    try {
      const data = r.json('data');
      if (route === 'auth/me' && r.status === 200) {
        mismatches.add(Number(data.user.email !== user.email));
      }
      ok =
        r.status === 200 &&
        (route === 'auth/me'
          ? data.user.email === user.email
          : Array.isArray(data.items));
    } catch {
      ok = false;
    }
    failures.add(!ok || !['api1', 'api2'].includes(id));
    if (!ok && vu.iterationInScenario === 0 && vu.idInTest === 1)
      console.warn(route, r.status);
    sleep(1);
  }
}
