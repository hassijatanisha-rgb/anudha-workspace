'use strict';

// How to use: task guides written for staff. **Bold** marks a button or menu item; tests check each one exists on
// a screen. screens lists the views (view or view:section) a guide belongs to, so the How to use button can open the
// guides for the screen the person is on. owner:true guides are shown only to the owner; head:true guides to the owner
// and department heads.
const howToRoles=[['all','All'],['everyone','Everyone'],['sales','Sales'],['accounts','Accounts'],['stores','Packing & delivery'],['service','Service'],['owner','Owner']];
const howToTopics=[
 {id:'start',role:'everyone',title:'Sign in and find your way around',screens:['contacts'],steps:[
  'Sign in with your employee ID and your password.',
  'The first time you sign in, choose your own password. You can change it later with **Change password** at the top of the page.',
  'Use the navigation menu to move between pages. On a phone, press **Menu**. Staff start on **My tasks**. Owners and department heads start on the **Dashboard**.',
  'Open **My tasks** every morning. Tasks and order steps given to you are there, most urgent first.',
  'Stuck? Press **How to use** at the top of any page to see the guide for that page.']},
 {id:'dashboard',role:'everyone',head:true,title:'See the day at a glance on the Dashboard',screens:['dashboard'],steps:[
  'Owners and department heads start on the **Dashboard**. Staff start on **My tasks**. Open counts everything still open now. Overdues and Due Today count lead follow-ups, tasks, order steps and service visits.',
  'Under Reporting period, choose Today, This week, This month, This quarter or This year. Custom lets you pick two dates. Periodic counts what came in during that period; Result counts what was finished in it. The Dashboard remembers your choice on this computer or phone.',
  'Owner and heads of department: **Team tasks** shows each person\'s tasks in the period: how many are open, completed and late. Heads see only their own department. Press a name to see that person\'s tasks and what they wrote when each was done.',
  'The **bell** at the top shows what is new for you: tasks given to you, work handed to you, and results of tasks you gave in the last 7 days. Press an item to go to it. Opening My tasks marks them as seen.',
  'Press a card to open its list. Cards that are not buttons have no single list to open.',
  'You only see cards for the parts of the software you can use. The Dashboard shows counts only, never amounts.']},
 {id:'todo',role:'everyone',title:'Do your tasks and give tasks to others',screens:['personal:task'],steps:[
  'Open **My tasks**. Tasks given to you are under To do: red is Do now, yellow is Urgent, grey is Normal. Late tasks have a red edge.',
  'When you finish a task, press **Mark done**.',
  'To give someone a task, press **+ New task**. Write what needs doing, choose who does it, how urgent it is and when it is due, then press **Save**. You can also give a task to yourself.',
  'Order steps sent to you are under **Work handed to me**. Press **Open** to go to the order, then **Mark my step done** when your part is finished.',
  'If you cannot finish an order step on time, press **Report delay**, write the reason and choose the new date.']},
 {id:'inquiry',role:'sales',title:'Record a phone call, message or walk-in',screens:['leads:leads'],steps:[
  'Open **Leads** and press **+ New inquiry**.',
  'Step 1: choose A client we already have, or Someone new and type their name and phone number. Choose the role of the person you spoke to (for example Procurement or Doctor).',
  'Step 2: write in a few words what they need, for example: price for 2 centrifuges.',
  'Step 3: choose how they contacted us.',
  'Step 4: choose the salesperson and the follow-up date if you know them, then press **Save inquiry**.',
  'If you left the salesperson empty, press **Pass to sales as lead** later and choose one.']},
 {id:'lead',role:'sales',title:'Follow up a lead',screens:['leads:leads'],steps:[
  'Open **Leads**. Late follow-ups are at the top. Press **Mine** to see only yours.',
  'The green box at the top of each lead is the next step and its date. Call the customer, then press **Edit** to write what was agreed and the next step.',
  'To give a lead to a colleague (for example the ultrasound specialist), press **Hand over**, choose them and write a short note of at least 5 words. It goes on their Work handed to me list.',
  'When they want a quote, press **Create Pro forma**. The client is filled in for you.',
  'When they buy, press **Mark won** and choose the Pro forma. If they do not, press **Mark lost** and give the reason.']},
 {id:'proforma',role:'sales',title:'Make a Pro forma and send it to accounts',screens:['sales:proformas'],steps:[
  'Open **Pro formas** and press **+ New Pro forma**.',
  'Choose the client, the contact person and the items with their quantities and prices. Press **Save Pro forma invoice**.',
  'Press **Print / PDF** to print it or save it as a PDF for the customer. You can still change a draft with **Edit draft**.',
  'After you send it, press **Record sent to client**. It is now locked so the customer and the ERP see the same copy.',
  'When the customer accepts, press **Submit to accounting** and type their LPO or acceptance reference. Accounts then reviews the quantities to invoice in Accounting.',
  'Find any Pro forma under **Pro formas**. Each one has a coloured tag: Draft, Revised, Sent to customer, Waiting approval, Approved · in delivery, Partially delivered, Delivered or Cancelled / rejected. Press a tag button at the top to show only those, or search by PF number, client or LPO.']},
 {id:'books-invoice',role:'accounts',title:'Invoices in Accounting',screens:['books:overview','books:invoices'],steps:[
  'After Sales presses **Submit to accounting**, open **Accounting**, then **Sales invoices**, choose the Pro forma and review its quantities. For 4 machines with 2 in stock, enter 2 under **Invoice now**.',
  'Check the invoice and due dates, Accounts reference and expected delivery date. Posting invoices and reserves only your selected units, queues them for packing and creates requested machine installation plans. The remaining quantities appear automatically in **Pending stock orders**.',
  'The delivery note is created with those reserved units. Pack and deliver it, then return to the same Pro forma when more stock arrives to invoice the balance. Use **Print** next to each invoice for a copy.',
  'When the TRA receipt for an invoice is issued, press **Record TRA receipt** next to it and type the receipt number, verification code and the customer\'s TIN and VRN. The printed tax invoice then shows them.',
  'A wrong invoice is never edited. Cancel its delivery before dispatch, void any allocated receipts, then **Void** the invoice with a reason. Its quantities return to the pending balance. Dispatched deliveries prevent voiding.']},
 {id:'books-receipt',role:'accounts',title:'Record money received from a customer',screens:['books:receipts'],steps:[
  'Open **Customer receipts**. Choose the customer, the date, the amount, how they paid and the account it went into.',
  'Their unpaid invoices appear. Type how much goes to each, or press **Apply to oldest invoices first**.',
  'Press **Record receipt**. Anything not applied stays as a credit for that customer.',
  'If a cheque bounces or a receipt was wrong, press **Void** next to it and give the reason.']},
 {id:'books-journal',role:'accounts',title:'Post expenses, bills and other entries',screens:['books:journal','books:accounts'],steps:[
  'Open **Journal entries**. Write a description and the date.',
  'Choose an account on each line and type the debit or the credit. Press **Add line** for more lines.',
  'When debits and credits are equal, press **Post entry**. A posted entry is never changed: use **Reverse** to undo it.',
  'Open **Chart of accounts** to add or rename accounts, and press **Ledger** next to any account to see every movement.']},
 {id:'books-reports',role:'accounts',title:'See the financial reports',screens:['books:reports'],steps:[
  'Open **Financial reports** and choose a report: trial balance, profit and loss, balance sheet, customer ageing or account ledger.',
  'Choose the dates and press **Show report**.',
  'Press **Download CSV** to open it in Excel, or **Print / PDF** for a copy.',
  'These are the company books: tax invoices, receipts and reports are all made here.']},
 {id:'packing',role:'stores',title:'Pack orders from the packing queue',screens:['packing:queue','packing:screen'],steps:[
  'Open **Packing queue** on your phone. Orders in red have the customer waiting in the lobby and always go first; then delivery orders, oldest first.',
  'Press **Take next**. You get the top order with its client and items; the stock to use is picked for you. Nobody else can get the same order.',
  'Pack and check every item, then press **Packed**. Only then can you take the next order.',
  'The clock on your order turns amber after 20 minutes. After 30 minutes it turns red and the stores head and the owner are told.',
  'Owner and stores head: press **Put back in queue** and write why, for example when a packer has to leave. The order keeps its place.',
  'Leave **Packing TV screen** open on the television in stores. It shows the waiting orders as big numbers and who is packing what, and updates by itself.',
  'Posting an invoice queues its selected units for packing. Accounts or sales can mark the customer as waiting in the lobby (cash, collecting now) on the delivery note until packing starts.']},
 {id:'delivery',role:'stores',title:'Pack and deliver an order',screens:['sales:delivery'],steps:[
  'Open **Delivery progress**. Each order shows the step it is on and who has it.',
  'When the order reaches you, press the button for the step you have just finished: **Send to downstairs sales**, **Start packing**, **Mark ready for delivery** or **Mark out for delivery**.',
  'After the customer signs, press **Record signed delivery note**.',
  'Press **Upload / view documents** to keep a photo or scan of the signed note with the order.',
  'The invoice already created the requested machine installation plans. Signed delivery links the delivered machines and serials to those plans, or reuses an existing installation, and allows on-site work to start.']},
 {id:'pending',role:'sales',title:'Customer wants more than we have',screens:['pending'],steps:[
  'For an accepted Pro forma, invoice the units available now in Accounting. The unbilled balance appears automatically in **Pending stock orders**. For an inquiry without an accepted order, press **New pending order**.',
  'For a manual request, choose the client and product and type the quantity still needed, then press **Save pending order**.',
  'The list shows when the stock has arrived, so you can call the customer back.',
  'To buy it in, press **Order from supplier**. For linked order balances, press **Open order / invoice balance** and invoice from the original Pro forma. Manual requests can be marked fulfilled after delivery.']},
 {id:'purchase',role:'sales',title:'Buy from a supplier',screens:['purchasing:orders','purchasing:suppliers'],steps:[
  'Open **Purchasing** and press **New purchase request**.',
  'Choose the supplier, for example Polymed. Then type each item and its quantity. Press **Add item** for more lines.',
  'Press **Send for approval**. The owner checks it and presses **Approve purchase**.',
  'Send the LPO to the supplier, then press **Place order with supplier** and type the LPO number.',
  'When the goods arrive, press **Goods arrived — close** and type the delivery note number.',
  'New suppliers are added under **Suppliers** with **New supplier**.']},
 {id:'install',role:'service',title:'Install a machine',screens:['service:installations'],steps:[
  'Open **Machines to install**. Requested machine installation plans appear when their units are invoiced, before delivery.',
  'Press **Assign engineer** and **Set work date** while delivery is being arranged. A coordinator handoff is separate from the engineer assignment.',
  'Wait for signed delivery. Once the delivered machine is linked and the engineer is on site, press **Start on-site work**.',
  'When you finish, press **Work finished · complete report**, then **Complete official report**. Fill in the machine details, who was trained and both signatures.',
  'Press **Print official report** for the customer copy. The next maintenance visit is added to the schedule by itself.']},
 {id:'service',role:'service',title:'Record a repair or service visit',screens:['service:schedule'],steps:[
  'Open **Service & maintenance schedule**. Planned visits are listed by date.',
  'For a repair that was not planned, press **Create service job**.',
  'Press **Assign engineer**, **Set work date** and, on the day, **Start on-site work**.',
  'When you finish, press **Complete official report** with the fault, work done, parts and signatures.',
  'Blank forms to print are under **Service forms**.']},
 {id:'clients',role:'everyone',title:'Find or fix a client or contact',screens:['contacts','review'],steps:[
  'Open **Client accounts** and type part of the client name or location.',
  'Yellow means one detail needs fixing. Red means several do.',
  'Press **Fix contacts** to see every contact that needs fixing, most urgent first.',
  'Correct the details and save. Press **Mark complete** when you have checked a contact.',
  'Deleted contacts go to **Deleted items**. Nothing is lost.']},
 {id:'products',role:'everyone',title:'Find a product or check stock',screens:['inventory:catalog','inventory:stock'],steps:[
  'Open **Products** and type part of the name, company or stock code.',
  'Yellow products have one detail to check, red products have several.',
  'Open **Stock & availability** to see how much is in each godown.']},
 {id:'move-stock',role:'stores',title:'Move stock between godowns',screens:['inventory:transfers'],steps:[
  'Open **Move stock**.',
  'Choose what to move, where it goes, how many cartons and when it should arrive. Press **Request transfer**.',
  'When it leaves, press **Dispatch sealed cartons**.',
  'At the other godown, count it and press **Receive or quarantine**.']},
 {id:'count',role:'stores',title:'Count stock on the shelf',screens:['stockcount:count'],steps:[
  'Open **Stock count** and choose your godown.',
  'Type part of the product name, company, model or AN code and pick the product.',
  'Type the quantity, unit and condition you see, then press **Save count**.',
  'If the product is not in the list, press **Product is not on the list** and describe it.',
  'A wrong count cannot be changed. Press **Void** and count it again.']},
 {id:'count-review',role:'owner',owner:true,title:'Start and check a stock count',screens:['stockcount:review'],steps:[
  'Open **Review stock counts** and press **Start a count**.',
  'As counts come in, press **Accept** or **Reject** for each one.',
  'When every godown is done, press **Close this count**.']},
 {id:'calendar',role:'everyone',title:'Your notes, reminders and calendar',screens:['personal:note','personal:event'],steps:[
  'Open **My notes & reminders**. Only you can see them.',
  'Press **New note** for something to keep, for example: fill out the service form for Aga Khan.',
  'Press **New reminder** for something with a time, for example: call Dr Mushi at 10:00. Tick Done when it is done.',
  'Open **My calendar** for meetings. Green entries are company events everyone can see.']},
 {id:'website-requests',role:'sales',title:'Answer a website inquiry or complaint',screens:['requests:inquiries','requests:complaints'],steps:[
  'Open **Website inquiries** or **Complaints**. New requests are at the top, marked New.',
  'Press **Take it** so everyone knows you are handling it, or **Give to…** to pass it to a colleague.',
  'If the request shows it was not confirmed automatically, press **Send confirmation on WhatsApp** and send the message that opens.',
  'Call or WhatsApp the customer. For an inquiry, press **Open lead** and follow it up in Leads.',
  'When it is sorted out, press **Mark resolved** and write what was done. The customer can check the progress with their request number.']},
 {id:'travel',role:'everyone',title:'Ask to travel to a client or meeting',screens:['travel'],steps:[
  'Open **Travel requests** and press **+ New travel request**.',
  'Tick everyone who is going, choose the client (or type another place), the reason and who you are meeting.',
  'Choose when you leave and when you are back. The trip length is shown for you. Press **Save**.',
  'The owner presses **Approve** or **Decline**. Everyone can see who is away under Upcoming and away now.',
  'When you are back, press **Trip done** and write how it went.']},
 {id:'reports',role:'everyone',title:'See reports',screens:['reports'],steps:[
  'Open **Reports**.',
  'Choose the week or month and press **Show report**.',
  'The report shows each person’s finished steps, average time per step and anything overdue.',
  'Press **Download CSV** to open it in Excel.']},
 {id:'staff',role:'owner',owner:true,title:'Add a staff member or department head',screens:['staff'],steps:[
  'Open **Staff** and press **Add employee**.',
  'Type the full name. The login is made from the name and a temporary password is shown once.',
  'Choose the **Role**: Staff, or **Department head** for someone who will add and manage their own team.',
  'Choose the **Department**. The usual parts for that department are ticked; change the ticks under **What this person can use**.',
  'Give the person their login and temporary password. They choose their own password the first time.',
  'To change what someone can use later, press **Change access** next to their name. Press **Switch off** when someone leaves.',
  'Accounts staff who prepare accounting forms also need **Give accounting access** next to their name.',
  'Under **Who does each step**, choose who receives each step of an order automatically.']},
 {id:'staff-head',role:'everyone',head:true,title:'Add your team (department heads)',screens:['staff'],steps:[
  'Open **Staff**. Your department is at the top; other departments are listed below for reference.',
  'Press **+ Add employee** and type the person’s full name. They join your department.',
  'Under **What this person can use**, tick the parts they need. Greyed-out parts are ones you do not have yourself; ask the owner.',
  'Press **Create login**. Give them the login and temporary password shown; they choose their own password at first sign-in.',
  'Press **Change access** next to a name to change what they can use, or **Reset password** if they forget it.',
  'When someone leaves, press **Switch off**. Their records stay and nobody can sign in with their login.']},
 {id:'two-step',role:'everyone',title:'Turn on two-step sign-in',screens:['settings'],steps:[
  'Install Google Authenticator or Microsoft Authenticator on your phone.',
  'Open **My settings** and, under **Two-step sign-in**, press **Turn on**.',
  'In the app, add an account and scan the picture. Type the 6 numbers it shows and press **Confirm**.',
  'From now on, after your password you type the 6 numbers from the app.',
  'Lost your phone? Ask your department head or the owner to press **Reset two-step** next to your name on the Staff page.']},
 {id:'text',role:'everyone',title:'Make the text bigger',screens:['settings'],steps:[
  'Open **My settings**.',
  'Under **Text size**, choose a larger size. It is saved on this computer or phone.']},
 {id:'problems',role:'everyone',title:'Something went wrong',screens:[],steps:[
  'If it says someone else changed the record, press **Refresh**, check the latest details and make your change again.',
  'Nothing is saved until you press **Save**.',
  'Menu items marked Not connected yet cannot be used yet.',
  'If you cannot open a page you need, ask the owner to check your access.']}
];
let howToRole='all',howToQuery='',howToFocus='',howToWalk=null;

function howToScreenKey(){
 const sections={packing:typeof packingSection!=='undefined'?packingSection:'',requests:typeof requestSection!=='undefined'?requestSection:'',sales:typeof salesSection!=='undefined'?salesSection:'',service:typeof serviceSection!=='undefined'?serviceSection:'',inventory:typeof inventorySection!=='undefined'?inventorySection:'',personal:typeof personalSection!=='undefined'?personalSection:'',leads:typeof leadSection!=='undefined'?leadSection:'',purchasing:typeof purchaseSection!=='undefined'?purchaseSection:'',stockcount:typeof countTab!=='undefined'?countTab:'',books:typeof booksSection!=='undefined'?booksSection:''};
 const section=sections[view];return section?`${view}:${section}`:view;
}
function howToForScreen(topic,key){const base=String(key).split(':')[0];return topic.screens.includes(key)||topic.screens.includes(base)}
function howToVisible(topic){if(topic.head)return me?.role==='owner'||me?.role==='head';return !topic.owner||me?.role==='owner'}
function howToMatches(topic,query,role){
 if(role&&role!=='all'&&topic.role!==role)return false;
 const words=String(query||'').toLowerCase().split(/\s+/).filter(Boolean);
 const text=`${topic.title} ${topic.steps.join(' ')}`.toLowerCase().replaceAll('*','');
 return words.every(word=>text.includes(word));
}
function howToStep(step){return esc(step).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>')}
function howToRoleName(role){return howToRoles.find(([key])=>key===role)?.[1]||''}
function howToDestination(screen){
 const [target,section]=screen.split(':');
 if(target==='books'||target==='accounting')return document.querySelector('#nav [data-view="books"][data-workspace-section="overview"]');
 return document.querySelector(section?`#nav [data-view="${target}"][data-workspace-section="${section}"]`:`#nav [data-view="${target}"]`);
}
function howToCanStart(screen){
 const button=howToDestination(screen);
 return !!button&&!button.hidden&&!button.disabled&&!button.closest('.nav-group')?.hidden;
}
function howToTopicCard(topic,open){
 return `<details class="card howto-topic"${open?' open':''}><summary><span>${esc(topic.title)}</span><small>${esc(howToRoleName(topic.role))}</small></summary><ol class="howto-steps">${topic.steps.map(step=>`<li>${howToStep(step)}</li>`).join('')}</ol>${topic.screens.length?howToCanStart(topic.screens[0])?`<div class="actions"><button type="button" data-howto-walk="${topic.id}">Walk me through it</button></div>`:`<p class="muted">This walkthrough requires access to ${['books','accounting'].includes(topic.screens[0].split(':')[0])?'Accounting':'this workspace'}.</p>`:''}</details>`;
}
function guide(){
 const visible=howToTopics.filter(howToVisible),focus=howToFocus?visible.filter(topic=>howToForScreen(topic,howToFocus)):[];
 const shown=visible.filter(topic=>howToMatches(topic,howToQuery,howToRole)&&!focus.includes(topic));
 $('#content').innerHTML=`<section class="howto">${workspacePageHeader({title:'How to use',subtitle:'Choose what you want to do. Each guide lists the steps in order. Press Walk me through it to follow the steps on the real page.'})}
 ${focus.length?`<section class="howto-here"><h2>For the page you were on</h2>${focus.map(topic=>howToTopicCard(topic,true)).join('')}</section>`:''}
 <label class="howto-search"><span>What do you want to do?</span><input id="howToSearch" type="search" value="${esc(howToQuery)}" placeholder="For example: pro forma, Tally, delivery, password" autocomplete="off"></label>
 <div class="tabs" role="group" aria-label="Show guides for">${howToRoles.filter(([key])=>key!=='owner'||me?.role==='owner').map(([key,label])=>`<button type="button" data-howto-role="${key}"${key===howToRole?' class="active" aria-pressed="true"':' aria-pressed="false"'}>${esc(label)}</button>`).join('')}</div>
 <div class="howto-list">${shown.map(topic=>howToTopicCard(topic,Boolean(howToQuery))).join('')||'<p class="empty">No guide matches. Try a shorter word, or ask the owner.</p>'}</div></section>`;
 $('#howToSearch').oninput=event=>{howToQuery=event.target.value;renderSearchPreservingPosition(event.target,guide)};
}
function howToGo(screen){
 const [target,section]=screen.split(':');
 if(target==='books'||target==='accounting')return openAccountingSection(target==='accounting'?'forms':section||'overview',{context:workspaceNavigationContext()});
 const button=howToDestination(screen);if(button)return navigateWorkspace(button);
}
function howToWalkPanel(){
 let panel=document.querySelector('#howToWalk');
 if(!howToWalk){panel?.remove();return;}
 if(!panel){panel=document.createElement('aside');panel.id='howToWalk';panel.className='howto-walk';panel.setAttribute('aria-live','polite');document.body.append(panel);}
 const topic=howToTopics.find(x=>x.id===howToWalk.id),index=howToWalk.step,last=index===topic.steps.length-1;
 panel.innerHTML=`<div class="heading"><small>STEP ${index+1} OF ${topic.steps.length}</small><button type="button" data-howto-close aria-label="Close guide">×</button></div><h2>${esc(topic.title)}</h2><p>${howToStep(topic.steps[index])}</p><div class="actions"><button type="button" data-howto-back${index===0?' disabled':''}>Back</button>${last?'<button type="button" data-howto-close>Done</button>':'<button type="button" data-howto-next>Next</button>'}</div>`;
}
let howToOpening=false;
function openHowToUse(){
 if(typeof busy!=='undefined'&&busy)return;
 const focus=view==='guide'?howToFocus:howToScreenKey(),button=document.querySelector('#nav [data-view="guide"]');
 howToOpening=true;try{if(button)button.click();else{view='guide';guide();}}finally{howToOpening=false;}
 howToFocus=focus;howToQuery='';howToRole='all';if(view==='guide')guide();
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('button');if(!button)return;
 // Opening How to use from the menu shows every guide; the header button (openHowToUse) shows this page's guides first.
 if(!howToOpening&&button.matches('#nav [data-view="guide"]')){howToFocus='';howToQuery='';}
 if(button.dataset.howtoRole){howToRole=button.dataset.howtoRole;guide();return;}
 if(button.dataset.howtoWalk){const topic=howToTopics.find(x=>x.id===button.dataset.howtoWalk);if(!topic||!howToVisible(topic))return;
  const screen=topic.screens[0],actor=me;
  if(!howToCanStart(screen)){message('This walkthrough requires access to the destination.',true);return;}
  howToWalk=null;howToWalkPanel();await howToGo(screen);
  if(me!==actor)return;
  if(!howToForScreen({screens:[screen]},howToScreenKey())||document.querySelector('#content [data-workspace-retry]')||!document.querySelector('#content h1')){if(view==='guide')message('The destination did not open. Check your access or try again.',true);return;}
  howToWalk={id:topic.id,step:0};howToWalkPanel();return;}
 if(!howToWalk)return;
 if(button.hasAttribute('data-howto-close')){howToWalk=null;howToWalkPanel();}
 else if(button.hasAttribute('data-howto-next')){howToWalk.step++;howToWalkPanel();}
 else if(button.hasAttribute('data-howto-back')){howToWalk.step=Math.max(0,howToWalk.step-1);howToWalkPanel();}
});
