const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = process.env.MATRIX_TEST_ROOT || path.resolve(__dirname, '..');
function mailHarness(env = {}) {
  let creates=0,sends=0,verifies=0,config;
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'utils/sendEmail.js'),'utf8'),{
    module, exports:module.exports, process:{env}, URL,
    require(name) {
      assert.equal(name,'nodemailer');
      return {createTransport(options){creates++;config=options;return {
        async sendMail(){sends++;return {accepted:['fixture@example.invalid']};},
        async verify(){verifies++;return true;},
      };}};
    },
  });
  return {mail:module.exports,env,stats:()=>({creates,sends,verifies,config})};
}
const passwordEnv=()=>({SMTP_HOST:'smtp.example.invalid',SMTP_USER:'fixture@example.invalid',SMTP_PASS:'synthetic-test-only'});
test('email module may load before configuration; first send uses subsequently loaded settings',async()=>{
  const h=mailHarness();assert.equal(h.stats().creates,0);
  Object.assign(h.env,passwordEnv());
  await h.mail({to:'fixture@example.invalid',subject:'Offline',text:'Fixture'});
  const state=h.stats();assert.equal(state.creates,1);assert.equal(state.sends,1);
  assert.equal(state.config.host,h.env.SMTP_HOST);assert.equal(state.config.port,587);
  assert.equal(state.config.requireTLS,true);assert.equal(state.config.secure,false);
  assert.equal(state.config.auth.pass,h.env.SMTP_PASS);
});
test('missing SMTP settings fail before transport creation or sending',async()=>{
  const h=mailHarness();
  await assert.rejects(h.mail({to:'fixture@example.invalid'}),error=>error.code==='EMAIL_NOT_CONFIGURED');
  assert.equal(h.stats().creates,0);assert.equal(h.stats().sends,0);
});
test('configuration check distinguishes invalid port and unsupported authentication',()=>{
  for(const settings of [{SMTP_PORT:'invalid'},{SMTP_PORT:'0'},{SMTP_AUTH_TYPE:'unsupported'}]) {
    const h=mailHarness({...passwordEnv(),...settings});
    assert.throws(()=>h.mail.validateConfiguration(),error=>error.code==='EMAIL_NOT_CONFIGURED');
    assert.equal(h.stats().creates,0);
  }
});
test('SMTP connection verification does not send a message',async()=>{
  const h=mailHarness({...passwordEnv(),SMTP_PORT:'465'});
  await h.mail.verify();assert.equal(h.stats().verifies,1);assert.equal(h.stats().sends,0);
  assert.equal(h.stats().config.secure,true);
});
test('OAuth SMTP supports an explicit Microsoft token endpoint without requiring a mailbox password',async()=>{
  const env={SMTP_HOST:'smtp.office365.com',SMTP_PORT:'587',SMTP_USER:'fixture@example.invalid',SMTP_AUTH_TYPE:'oauth2',
    SMTP_OAUTH_CLIENT_ID:'fixture-app',SMTP_OAUTH_CLIENT_SECRET:'fixture-client-secret',
    SMTP_OAUTH_REFRESH_TOKEN:'fixture-refresh',SMTP_OAUTH_TOKEN_URL:'https://login.microsoftonline.com/fixture-tenant/oauth2/v2.0/token'};
  const h=mailHarness(env);await h.mail.verify();const auth=h.stats().config.auth;
  assert.equal(auth.type,'OAuth2');assert.equal(auth.accessUrl,env.SMTP_OAUTH_TOKEN_URL);
  assert.equal(auth.refreshToken,env.SMTP_OAUTH_REFRESH_TOKEN);assert.equal('pass' in auth,false);
  assert.equal(h.stats().sends,0);
});
test('OAuth configuration rejects missing credentials and insecure token endpoints before network access',()=>{
  for(const tokenUrl of ['', 'http://example.invalid/token','https://fixture:secret@example.invalid/token']) {
    const h=mailHarness({...passwordEnv(),SMTP_AUTH_TYPE:'oauth2',SMTP_OAUTH_TOKEN_URL:tokenUrl});
    assert.throws(()=>h.mail.validateConfiguration(),error=>error.code==='EMAIL_NOT_CONFIGURED');
    assert.equal(h.stats().creates,0);
  }
});
test('missing deployment mail configuration gives the same 503 for every account and performs zero database operations',async()=>{
  let lookups=0,writes=0;
  const module={exports:{}};const h=mailHarness();
  vm.runInNewContext(fs.readFileSync(path.join(root,'controllers/passwordResetController.js'),'utf8'),{
    module,exports:module.exports,console:{error(){}},
    require(name){
      if(name==='../utils/sendEmail')return h.mail;
      if(name==='../models/User')return {findOne:async()=>{lookups++;},findOneAndUpdate:async()=>{writes++;},updateOne:async()=>{writes++;}};
      if(name==='bcryptjs'||name==='crypto'||name==='jsonwebtoken')return {};
      throw new Error('Unexpected dependency');
    },
  });
  const bodies=[];
  for(const email of ['one@student.guc.edu.eg','two@guc.edu.eg']) {
    const res={statusCode:200,status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;}};
    await module.exports.forgotPassword({body:{email}},res);
    assert.equal(res.statusCode,503);bodies.push(JSON.stringify(res.body));
  }
  assert.equal(bodies[0],bodies[1]);assert.equal(lookups,0);assert.equal(writes,0);
});
