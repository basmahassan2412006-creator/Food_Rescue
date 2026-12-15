
// ===== منطق التسعير (منقول من foodrescue_pricing.py بنفس القيم) =====
const MAXD=70,STEP=10,SLOW=20,BX=10,MAXB=70,MAXI=3,MINSELL=30,DONH=2;
const TP=[[22,50],[21,40],[20,20],[19,10],[18,5]],OP=[[6,0],[3,5],[1,10],[0,15]],FP={cooked:10,prepared:5,bakery:0};

const r2=x=>Math.round(x*100)/100;

const pick=(t,v)=>{
  for(const [f,p] of t)
    if(v>=f)return p;
  return 0;
};

function calc(price,h,o,type){
  const t=pick(TP,h),od=pick(OP,o),f=FP[type]??0,tot=t+od+f,c=Math.min(tot,MAXD);
  return{t,o:od,f,tot,pct:c,capped:tot>MAXD,final:r2(price*(1-c/100))};
}

function suggestBundles(items,max=3){
  const pool=items.filter(i=>["Available","QC_Passed"].includes(i.status)&&i.qty>0&&i.discount_percent>0);
  const slow=pool.filter(i=>i.discount_percent>=SLOW||i.orders_last_hour===0);
  const srt=(a,b)=>b.discount_percent-a.discount_percent||b.price-a.price;

  slow.sort(srt);
  pool.sort(srt);

  const used=new Set(),out=[];

  for(const a of slow){
    if(used.has(a.id))continue;

    const ch=[a];

    for(const c of pool){
      if(ch.length>=MAXI)break;
      if(c.id===a.id||used.has(c.id))continue;
      if(ch.some(x=>x.category===c.category))continue;
      ch.push(c);
    }

    if(ch.length<2)continue;

    const orig=r2(ch.reduce((s,i)=>s+i.price,0));
    const after=r2(ch.reduce((s,i)=>s+r2(i.price*(1-i.discount_percent/100)),0));

    let p=r2(after*(1-BX/100));
    const fl=r2(orig*(1-MAXB/100));

    if(p<fl)p=fl;

    out.push({
      ids:ch.map(i=>i.id),
      names:ch.map(i=>i.name),
      orig,
      after,
      price:p,
      pct:Math.round((1-p/orig)*1000)/10,
      saving:r2(orig-p)
    });

    ch.forEach(i=>used.add(i.id));

    if(out.length>=max)break;
  }

  return out;
}

function rescue(i,mins,canBundle){
  if(i.qty<=0)return{a:"done"};
  if(i.status==="QC_Rejected"||i.hours_to_expiry<=0)return{a:"waste"};
  if(i.status==="Pending_QC")return{a:"wait_qc"};

  if(i.discount_percent<MAXD)
    return{a:"deeper",np:mins<MINSELL?MAXD:Math.min(i.discount_percent+STEP,MAXD)};

  if(canBundle)return{a:"bundle"};
  if(i.hours_to_expiry>=DONH)return{a:"donate"};

  return{a:"waste",late:true};
}

// ===== البيانات التجريبية =====
let seq=8;

const mk=(id,name,cat,price,qty,exp,ord,st)=>({
  id,name,cat,price,qty,total:qty,exp,ord,status:st,
  manual:null,sold:0,rev:0,donated:0,wasted:0,bundled:false
});

const items=[
  mk("M1","فراخ مشوية","cooked",120,6,5,0,"QC_Passed"),
  mk("M2","أرز","prepared",30,10,5,1,"Available"),
  mk("M3","شريحة كيك","bakery",25,4,6,3,"QC_Passed"),
  mk("M4","مكرونة","prepared",35,8,4,5,"Pending_QC"),
  mk("M5","سلطة","prepared",20,2,3,0,"QC_Passed"),
  mk("M6","يخنة لحمة","cooked",90,3,5,0,"QC_Passed"),
  mk("M7","عيش","bakery",10,20,8,9,"Available")
];

const charities=["جمعية الأورمان","بنك الطعام المصري","جمعية رسالة"];
const approved=[];
const donationsLog=[];

const S={hour:20,close:23};

const $=id=>document.getElementById(id);

const esc=s=>String(s).replace(/[&<>"']/g,c=>({
  "&":"&amp;",
  "<":"&lt;",
  ">":"&gt;",
  '"':"&quot;",
  "'":"&#39;"
}[c]));

const find=id=>items.find(i=>i.id===id);

const cat={
  cooked:"مطبوخ",
  prepared:"محضّر",
  bakery:"مخبوزات"
};

const stLabel={
  Pending_QC:["بانتظار الفحص","b-wait"],
  QC_Passed:["معتمد","b-ok"],
  QC_Rejected:["مرفوض","b-bad"],
  Available:["متاح","b-ok"]
};

// ===== حساب السعر والخصم =====
function view(i){
  const c=calc(i.price,S.hour,i.ord,i.cat);
  const pct=i.manual!=null?i.manual:c.pct;

  return{
    id:i.id,
    name:i.name,
    category:i.cat,
    price:i.price,
    qty:i.qty,
    status:i.status,
    orders_last_hour:i.ord,
    hours_to_expiry:i.exp,
    discount_percent:pct,
    final:r2(i.price*(1-pct/100)),
    c
  };
}

const views=()=>items.map(view);

// ===== رسائل التنبيه =====
const toast=t=>{
  const m=$("msg");
  m.textContent=t;
  m.style.display="block";

  clearTimeout(toast.t);
  toast.t=setTimeout(()=>m.style.display="none",2800);
};

// ===== نموذج التبرع للجمعيات =====
function renderCharityForm(){
  const orgSel=$("c-org");
  const itemSel=$("c-item");
  const logBox=$("c-log");

  if(!orgSel||!itemSel)return;

  const prevOrg=orgSel.value;
  const prevItem=itemSel.value;

  orgSel.innerHTML=charities.map(c=>
    `<option value="${esc(c)}">${esc(c)}</option>`
  ).join("");

  if(prevOrg&&charities.includes(prevOrg))
    orgSel.value=prevOrg;

  itemSel.innerHTML=items.map(i=>{
    const st=(stLabel[i.status]||["غير متاح"])[0];

    return `<option value="${esc(i.id)}">${esc(i.name)} (${st} — متاح ${i.qty})</option>`;
  }).join("");

  if(prevItem&&find(prevItem))
    itemSel.value=prevItem;

  if(logBox){
    logBox.innerHTML=donationsLog.length
      ?donationsLog.map(d=>
        `<p class="empty">✔ ${d.qty} وجبة من <b>${esc(d.itemName)}</b> (${esc(d.type)}) ← <b>${esc(d.org)}</b></p>`
      ).join("")
      :"";
  }
}

// ===== تحديث واجهة المطعم =====
function render(){
  const vs=views();
  const mins=(S.close-S.hour)*60;

  // ملخص الفائض
  const sold=items.reduce((s,i)=>s+i.sold,0);
  const don=items.reduce((s,i)=>s+i.donated,0);
  const wst=items.reduce((s,i)=>s+i.wasted,0);
  const left=items.reduce((s,i)=>s+i.qty,0);
  const rev=items.reduce((s,i)=>s+i.rev,0);
  const tot=items.reduce((s,i)=>s+i.total,0);

  $("stats").innerHTML=[
    ["good",sold,"وجبة اتباعت"],
    ["good",don,"وجبة اتبرع بها"],
    ["bad",wst,"وجبة هدر"],
    ["",left,"لسه متبقية"],
    ["good",r2(rev)+" ج.م","إيراد من الفائض"]
  ].map(([k,v,l])=>
    `<div class="stat ${k}"><b>${v}</b><span>${l}</span></div>`
  ).join("");

  const rate=tot?Math.round((sold+don)/tot*100):0;

  $("bar").style.width=rate+"%";
  $("barnote").textContent=`نسبة الإنقاذ: ${rate}% من إجمالي ${tot} وجبة اتسجلت.`;

  // جدول الأصناف
  $("rows").innerHTML=vs.map(v=>{
    const i=find(v.id);

    let [lb,cl]=stLabel[i.status]||["منتهي","b-off"];

    if(i.qty===0){
      lb=i.donated&&!i.sold?"تم التبرع":i.sold?"تم البيع":"سُجّل كهدر";
      cl="b-off";
    }

    const sell=i.qty>0&&["Available","QC_Passed"].includes(i.status);

    return `<tr>
      <td>
        <b>${esc(i.name)}</b>
        <small>${cat[i.cat]}${i.bundled?" · داخل بندل":""}</small>
      </td>

      <td><span class="badge ${cl}">${lb}</span></td>

      <td>${i.qty}</td>
      <td>${i.exp} ساعة</td>

      <td>
        <input type="number" min="0" max="${MAXD}" value="${v.discount_percent}" data-disc="${i.id}" aria-label="خصم ${esc(i.name)}">

        <small>
          وقت ${v.c.t} + طلبات ${v.c.o} + نوع ${v.c.f}
          ${v.c.capped?" (وصل للحد الأقصى)":""}
          ${i.manual!=null?` · معدّل يدويًا <a href="#" data-reset="${i.id}">رجوع</a>`:""}
        </small>
      </td>

      <td>
        <span class="price-old">${i.price}</span>
        <b>${v.final}</b> ج.م
      </td>

      <td>
        <div class="acts">
          ${i.status==="Pending_QC"
            ?`<button data-qc="${i.id}:QC_Passed" title="محاكاة">اعتماد</button>
              <button class="warn" data-qc="${i.id}:QC_Rejected" title="محاكاة">رفض</button>`
            :""}

          ${sell?`<button data-sell="${i.id}">بيع وحدة</button>`:""}
        </div>
      </td>
    </tr>`;
  }).join("");

  // اقتراحات الوجبات المجمعة
  const bs=suggestBundles(vs.filter(v=>!find(v.id).bundled));
  const inB=new Set(bs.flatMap(b=>b.ids));

  $("bun").innerHTML=bs.length
    ?bs.map((b,k)=>`
      <div class="card">
        <p><b>${b.names.map(esc).join(" + ")}</b></p>

        <p>
          السعر الأصلي ${b.orig}
          ← بعد خصم الأصناف ${b.after}
          ← <b>سعر الوجبة ${b.price} ج.م</b>
          <br>
          خصم إجمالي ${b.pct}% · توفير ${b.saving} ج.م
        </p>

        <div class="row">
          <label>
            سعر الوجبة
            <input type="number" min="1" step="0.5" value="${b.price}" id="bp${k}" style="width:90px">
          </label>

          <button class="pri" data-bun="${k}">موافقة</button>
        </div>
      </div>
    `).join("")
    :`<p class="empty">مفيش وجبات مجمّعة مقترحة دلوقتي. الاقتراح بيظهر لما يبقى فيه صنفين على الأقل من أنواع مختلفة معتمدين وعليهم خصم.</p>`;

  window._bs=bs;

  $("approved").innerHTML=approved.length
    ?`<h2 style="font-size:15px">وجبات معتمدة</h2>`+
      approved.map(a=>
        `<p class="empty">✔ ${a.names.map(esc).join(" + ")} — ${a.price} ج.م</p>`
      ).join("")
    :"";

  // اقتراحات الإنقاذ
  const cards=vs.map(v=>{
    const i=find(v.id);
    const d=rescue(v,mins,inB.has(v.id));

    if(d.a==="done")return "";

    const n=`<b>${esc(i.name)}</b>`;

    if(d.a==="wait_qc")
      return `<div class="card info"><p>${n}: مفيش قرار قبل نتيجة فحص الجودة.</p></div>`;

    if(d.a==="deeper")
      return `<div class="card">
        <p>
          ${n}: ${mins<MINSELL?"باقي أقل من 30 دقيقة على الإغلاق، ":""}
          ارفع الخصم من ${v.discount_percent}% إلى <b>${d.np}%</b>.
        </p>
        <div class="row">
          <button class="pri" data-deep="${i.id}:${d.np}">موافقة</button>
        </div>
      </div>`;

    if(d.a==="bundle")
      return `<div class="card">
        <p>${n}: الخصم وصل للحد الأقصى. الأفضل تضمّه في وجبة مجمّعة (فوق).</p>
      </div>`;

    if(d.a==="donate")
      return `<div class="card donate">
        <p>${n}: صالح وآمن وماينفعش يتجمّع. حوّله لجمعية خيرية (${i.qty} وجبة).</p>

        <div class="row">
          <select id="ch${i.id}">
            ${charities.map(c=>`<option>${esc(c)}</option>`).join("")}
          </select>

          <button class="pri" data-don="${i.id}">تحويل للجمعية</button>
        </div>
      </div>`;

    return `<div class="card waste">
      <p>
        ${n}: ${d.late?"الوقت قليل على استلام الجمعية":"الصنف مش آمن للبيع أو التبرع"}.
        سجّله كهدر.
      </p>

      <div class="row">
        <button class="warn" data-waste="${i.id}">تسجيل كهدر</button>
      </div>
    </div>`;
  }).filter(Boolean);

  $("sug").innerHTML=cards.length
    ?cards.join("")
    :`<p class="empty">مفيش اقتراحات دلوقتي. كل الأصناف متعامل معاها.</p>`;

  // تحديث نموذج التبرعات
  renderCharityForm();
}

// ===== أحداث الأزرار =====
document.addEventListener("click",e=>{
  const t=e.target.closest("[data-qc],[data-sell],[data-deep],[data-don],[data-waste],[data-bun],[data-reset]");

  if(!t)return;

  e.preventDefault();

  const d=t.dataset;

  if(d.qc){
    const[id,s]=d.qc.split(":");
    find(id).status=s;
    toast(s==="QC_Passed"?"تم اعتماد الصنف":"تم رفض الصنف");
  }

  else if(d.sell){
    const i=find(d.sell);
    const p=view(i).final;

    i.qty--;
    i.sold++;
    i.rev+=p;

    toast(`اتباعت وحدة من ${i.name} بـ ${p} ج.م`);
  }

  else if(d.deep){
    const[id,p]=d.deep.split(":");

    find(id).manual=+p;

    toast(`الخصم بقى ${p}%`);
  }

  else if(d.don){
    const i=find(d.don);
    const ch=$("ch"+i.id).value;

    donationsLog.unshift({
      org:ch,
      itemName:i.name,
      type:"تبرع مجاني",
      qty:i.qty
    });

    i.donated+=i.qty;

    toast(`${i.qty} وجبة اتحولت إلى ${ch}`);

    i.qty=0;
  }

  else if(d.waste){
    const i=find(d.waste);

    i.wasted+=i.qty;
    i.qty=0;

    toast("اتسجل كهدر");
  }

  else if(d.reset){
    find(d.reset).manual=null;
  }

  else if(d.bun!==undefined){
    const b=window._bs[+d.bun];
    const p=+$("bp"+d.bun).value;

    b.ids.forEach(id=>find(id).bundled=true);

    approved.push({
      names:b.names,
      price:p
    });

    toast("تمت الموافقة على الوجبة المجمّعة");
  }

  render();
});

// ===== تأكيد التبرع من النموذج المستقل =====
if($("c-btn")){
  $("c-btn").onclick=()=>{
    const org=$("c-org").value;
    const item=find($("c-item").value);
    const type=$("c-type").value;
    const qty=+$("c-qty").value;

    if(!item){
      toast("اختر صنفاً أولاً");
      return;
    }

    if(item.status!=="QC_Passed"){
      toast(`مرفوض: "${item.name}" لازم يكون معتمد من فحص الجودة أولاً`);
      return;
    }

    if(isNaN(qty)||qty<=0||qty>item.qty){
      toast(`الكمية غير صالحة (المتاح: ${item.qty})`);
      return;
    }

    item.qty-=qty;
    item.donated+=qty;

    donationsLog.unshift({
      org,
      itemName:item.name,
      type,
      qty
    });

    toast(`تم تحويل ${qty} وجبة من ${item.name} إلى ${org}`);

    render();
  };
}

// ===== تغيير الخصم يدويًا =====
document.addEventListener("change",e=>{
  const id=e.target.dataset.disc;

  if(!id)return;

  const v=Math.max(0,Math.min(MAXD,+e.target.value||0));

  find(id).manual=v;

  render();
});

// ===== إضافة صنف جديد =====
$("add").onclick=()=>{
  const name=$("n-name").value.trim();
  const price=+$("n-price").value;
  const qty=+$("n-qty").value;

  if(!name||price<=0||qty<=0){
    toast("اكتب اسم الصنف وسعر وكمية أكبر من صفر");
    return;
  }

  const i=mk(
    "M"+seq++,
    name,
    $("n-cat").value,
    price,
    qty,
    +$("n-exp").value,
    +$("n-ord").value||0,
    "Pending_QC"
  );

  items.push(i);

  $("n-name").value="";

  toast("اتضاف الصنف وبانتظار فحص الجودة");

  render();
};

// ===== إعداد اختيار الوقت =====
$("hour").innerHTML=[17,18,19,20,21,22,23].map(h=>
  `<option value="${h}"${h===S.hour?" selected":""}>${h}:00</option>`
).join("");

$("close").innerHTML=[22,23,24].map(h=>
  `<option value="${h}"${h===S.close?" selected":""}>${h===24?"12:00 ص":h+":00"}</option>`
).join("");

$("hour").onchange=e=>{
  S.hour=+e.target.value;
  render();
};

$("close").onchange=e=>{
  S.close=+e.target.value;
  render();
};

// ===== تشغيل الصفحة =====
render();
