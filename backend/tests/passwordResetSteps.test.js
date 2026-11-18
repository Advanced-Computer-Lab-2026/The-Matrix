const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createFakeDb } = require('./helpers/fakeDb');
const M = createFakeDb().install();
process.env.JWT_SECRET = 'isolated-password-reset-test-secret';
const controller = require('../controllers/passwordResetController');
async function call(handler, body) {
  const response = { statusCode: 200, status(code) { this.statusCode=code; return this; }, json(data) { this.body=data; return this; } };
  await handler({body},response); return response;
}
async function fixture(attempts=0) {
  M.User.rows.length=0;
  return M.User.seed({email:'test@guc.edu.eg',password:'unchanged',resetOTP:await bcrypt.hash('123456',4),
    resetOTPExpiresAt:new Date(Date.now()+600000),resetOTPAttempts:attempts});
}
test('verified code unlocks password reset without changing the password early, and is single-use', async()=>{
  const user=await fixture();
  const verified=await call(controller.verifyResetOtp,{email:user.email,otp:'123456'});
  assert.equal(verified.statusCode,200); assert.ok(verified.body.resetToken);
  assert.throws(()=>jwt.verify(verified.body.resetToken,process.env.JWT_SECRET),/invalid signature/,'reset grants cannot be used as login tokens');
  assert.equal(user.password,'unchanged');
  const body={email:user.email,resetToken:verified.body.resetToken,newPassword:'New-password-123'};
  assert.equal((await call(controller.resetPassword,body)).statusCode,200);
  assert.equal(await bcrypt.compare(body.newPassword,user.password),true);
  assert.equal(user.resetOTP,null);
  assert.equal((await call(controller.resetPassword,body)).statusCode,400);
});
test('wrong, expired and exhausted codes never return a reset token', async()=>{
  const user=await fixture();
  let result=await call(controller.verifyResetOtp,{email:user.email,otp:'654321'});
  assert.equal(result.statusCode,400); assert.equal(result.body.resetToken,undefined);
  assert.equal(user.resetOTPAttempts,1);
  user.resetOTPExpiresAt=new Date(Date.now()-1);
  assert.equal((await call(controller.verifyResetOtp,{email:user.email,otp:'123456'})).statusCode,400);
  user.resetOTPExpiresAt=new Date(Date.now()+600000); user.resetOTPAttempts=5;
  assert.equal((await call(controller.verifyResetOtp,{email:user.email,otp:'123456'})).statusCode,400);
  assert.equal(user.password,'unchanged');
});
test('a correct fifth attempt can finish reset; replacement codes invalidate old grants', async()=>{
  const user=await fixture(4);
  const result=await call(controller.verifyResetOtp,{email:user.email,otp:'123456'});
  assert.equal(result.statusCode,200); assert.equal(user.resetOTPAttempts,5);
  const oldHash=user.resetOTP;
  user.resetOTP=await bcrypt.hash('789012',4);
  const body={email:user.email,resetToken:result.body.resetToken,newPassword:'New-password-123'};
  assert.equal((await call(controller.resetPassword,body)).statusCode,400);
  user.resetOTP=oldHash;
  assert.equal((await call(controller.resetPassword,body)).statusCode,200);
});
test('expired or unrelated signed tokens cannot reset a password', async()=>{
  const user=await fixture();
  for(const token of [jwt.sign({id:user._id},process.env.JWT_SECRET),jwt.sign({purpose:'password-reset',email:user.email},process.env.JWT_SECRET,{expiresIn:-1})]) {
    assert.equal((await call(controller.resetPassword,{email:user.email,resetToken:token,newPassword:'New-password-123'})).statusCode,400);
  }
  assert.equal(user.password,'unchanged');
});
