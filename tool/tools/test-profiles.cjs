'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=function profiles(out){
 const owned=new Set();
 return {
  track(profile){
   if(path.resolve(path.dirname(profile))!==path.resolve(out)||!/^b[0-9]+$/.test(path.basename(profile)))
    throw Error('invalid-test-profile');
   owned.add(profile);
  },
  finish(status){
   if(!/^passed(?:-|$)/.test(status)||process.exitCode)return;
   for(const dir of owned){
    if(fs.lstatSync(dir).isSymbolicLink())throw Error('unexpected-profile-link');
    fs.rmSync(dir,{recursive:true,maxRetries:5});
   }
  }
 };
};
