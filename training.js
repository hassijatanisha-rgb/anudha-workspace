'use strict';
// Temporary HOD training release. Keep customer details readable without launching a call or message.
const trainingContactBlocked=true;
(()=>{
 const selector='a[href^="tel:" i],a[href^="sms:" i],a[href^="mailto:" i],a[href^="https://wa.me/" i],a[href^="whatsapp:" i]';
 function disable(link){
  link.removeAttribute('href');
  link.setAttribute('aria-disabled','true');
  link.title='Customer contact is disabled during training';
 }
 function inspect(root){
  if(root.nodeType!==1)return;
  if(root.matches(selector))disable(root);
  root.querySelectorAll(selector).forEach(disable);
 }
 inspect(document.body);
 new MutationObserver(changes=>{
  for(const change of changes){
   if(change.type==='attributes'){
    if(change.target.matches(selector))disable(change.target);
   }else change.addedNodes.forEach(inspect);
  }
 }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
})();
