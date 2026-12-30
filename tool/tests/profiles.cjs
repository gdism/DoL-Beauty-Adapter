const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),E=require('../src/engine.js');
(async()=>{
 let script='/* twine-user-script #1: "ignored.js" */ignored\r\n/* twine-user-script #2: "renderer\\main.js" */\r\n main(); \r\n/* twine-user-script #3: "last.js" */\r\n last();\r\n',passage=' caption(); ',calls=0;
 const main=await E.hash('main();'),last=await E.hash('last();'),caption=await E.hash('caption();');
 const knownScript=script;
 const profiles=[{version:'wrong',rendererProfileHash:'wrong',rendererWhitelist:[['renderer/main.js','wrong'],['last.js',last],['passage:Caption',caption]]},{version:'test',rendererProfileHash:'expected',rendererWhitelist:[['renderer/main.js',main],['last.js',last],['passage:Caption',caption]]}];
 const sandbox={window:{},document:{getElementById:()=>({textContent:script})},DBMConfig:{profiles},DBMEngine:{hash:async s=>{calls++;return E.hash(s);}},modUtils:{getPassageData:()=>({content:passage})},setTimeout};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/profiles.js'),'utf8'),sandbox);const match=sandbox.window.DBMProfiles.match;
 assert.equal((await match()).rendererProfileHash,'expected');assert.equal(calls,3);console.log('PASS selected source/last segment/CRLF/passage hashes and per-call deduplication');
 script=script.replace('main();','changed();');assert.equal((await match()).status,'unknown-host');console.log('PASS source mutation invalidates next match');
 script=script.replace('changed();','main();');passage='changed();';assert.equal((await match()).status,'unknown-host');console.log('PASS passage mutation invalidates next match');
 passage=' caption(); ';assert.equal((await match()).status,'matched');script='';assert.equal((await match()).status,'unavailable');console.log('PASS restoration and unavailable source remain explicit');
 sandbox.DBMHostIdentity={identify:async()=>({status:'identified',gameVersion:'test',candidateBuilds:['verified-build'],readyToApply:false})};sandbox.window.DBMHostIdentity=sandbox.DBMHostIdentity;sandbox.DBMConfig.hostIdentities={};sandbox.StartConfig={version:'test'};script='/* twine-user-script #2: \"renderer/main.js\" */changed();';const identity=await sandbox.window.DBMProfiles.identify();assert.equal(identity.status,'identified');assert.equal(identity.readyToApply,false);assert.equal((await match()).status,'unknown-host');console.log('PASS known version identity does not relax legacy compatibility guard');
 await assert.rejects(sandbox.window.DBMProfiles.targetVersion(),/适配条件尚未通过验证/);script=knownScript;passage=' caption(); ';assert.equal(await sandbox.window.DBMProfiles.targetVersion(),'test');sandbox.StartConfig.version='different';await assert.rejects(sandbox.window.DBMProfiles.targetVersion(),/适配条件尚未通过验证/);console.log('PASS UI/API shared target guard requires both exact profile and actual game version');
})().catch(e=>{console.error(e);process.exitCode=1;});
