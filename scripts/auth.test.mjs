import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {JSDOM} from 'jsdom';
import {backendError,isAuthServiceFailure} from '../src/lib/backend-errors.ts';
const smtp={code:'unexpected_failure',status:500,message:'Error sending confirmation email'};
const source=stripTypeScriptTypes((await readFile(new URL('../src/scripts/account.ts',import.meta.url),'utf8')).replace(/^import[^\n]*\n/gm,''));
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function fixture(error=smtp){
 const dom=new JSDOM(`<section id="account-app" data-callback="/auth/callback/"><p id="account-status"></p><p id="account-support" hidden><a href="/about/#contact-email">联系博主</a></p><div id="account-guest" hidden><button data-mode="login"></button><button data-mode="signup"></button><button data-mode="reset"></button><form id="login-form"><input name="email"><input name="password"><button>登录</button></form><form id="signup-form"><input name="nickname"><input name="email"><input name="password"><input name="confirm"><button>注册</button></form><form id="reset-form"><input name="email"><button>重设</button></form><form id="resend-form"><input name="email"><button>重发</button></form></div><div id="account-member" hidden><span id="member-name"></span><span id="member-email"></span><a id="account-return" href="/"></a><button id="signout"></button><form id="nickname-form"><input name="nickname"><button></button></form><form id="password-form"><input name="password"><input name="confirm"><button></button></form></div></section>`,{url:'https://jy.xn--wut303ivvd.space/account/',runScripts:'outside-only'});
 const calls=[];
 dom.window.backend={auth:{onAuthStateChange(){},getUser:async()=>({data:{user:null},error:null}),signUp:async input=>{calls.push(input);return{data:{user:null,session:null},error};},resetPasswordForEmail:async()=>({error}),resend:async()=>({error})}};
 dom.window.backendError=backendError;dom.window.isAuthServiceFailure=isAuthServiceFailure;dom.window.eval(source);await tick();
 return {dom,d:dom.window.document,calls,async submit(id,values){const form=this.d.getElementById(id);for(const [name,value] of Object.entries(values))form.querySelector('[name="'+name+'"]').value=value;form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await tick();await tick();}};
}
test('发信失败和服务故障有明确提示，不误报网络、不暴露 SMTP 细节',()=>{
 const message=backendError(smtp,'auth');assert.match(message,/邮件.*发送失败/);assert.ok(!message.includes('检查网络'));assert.equal(isAuthServiceFailure(smtp),true);
 assert.ok(!backendError({message:'535 smtp password rejected',status:500},'auth').includes('535'));
 assert.match(backendError({message:'Database error saving new user',status:500},'auth'),/无法保存信息/);
 assert.match(backendError({message:'unknown internal error',status:500},'auth'),/账户服务暂时出错/);
 assert.match(backendError({message:'Failed to fetch'},'auth'),/检查网络/);
});
test('注册关闭、邮件发送限流和未验证邮箱分别提示，登录条件保持不变',()=>{
 assert.match(backendError({code:'signup_disabled',message:''},'auth'),/注册服务暂未开放/);
 assert.match(backendError({code:'over_email_send_rate_limit',status:429,message:''},'auth'),/邮件发送过于频繁/);
 assert.match(backendError({code:'email_not_confirmed',message:''},'auth'),/完成邮箱验证/);
 assert.equal(isAuthServiceFailure({code:'invalid_credentials',status:400,message:''}),false);
});
test('注册邮件失败保留输入并显示联系入口；成功发送才清空表单',async()=>{
 for(const error of [smtp,null]){
  const f=await fixture(error);try{
   const values={nickname:'测试读者',email:'reader@example.test',password:'Long-Password-123!',confirm:'Long-Password-123!'};await f.submit('signup-form',values);
   assert.equal(f.calls.length,1);assert.equal(f.calls[0].options.emailRedirectTo,'https://jy.xn--wut303ivvd.space/auth/callback/');
   const form=f.d.querySelector('#signup-form');assert.equal(form.querySelector('[name=email]').value,error?values.email:'');assert.equal(form.querySelector('[name=password]').value,error?values.password:'');
   assert.equal(f.d.querySelector('#account-support').hidden,!error);assert.equal(form.querySelector('button').disabled,false);
   assert.match(f.d.querySelector('#account-status').textContent,error?/发送失败/:/请求已受理/);
  }finally{f.dom.window.close();}
 }
});
test('重新发送与密码重设的发信错误不显示成功，也不会放弃邮箱验证',async()=>{
 const f=await fixture();try{
  for(const id of ['resend-form','reset-form']){await f.submit(id,{email:'reader@example.test'});assert.match(f.d.querySelector('#account-status').textContent,/发送失败/);assert.equal(f.d.querySelector('#account-support').hidden,false);}
  assert.equal(f.calls.length,0);
 }finally{f.dom.window.close();}
});
