const $ = id => document.getElementById(id);
const sampleSize = () => +$('sampleSize').value;
const sampleLabel = () => sampleSize().toLocaleString('ko-KR');

const PRESETS = {
  kncsp20:{se:68.93,sp:89.09,prev:0.44946,n:'KNCSP 2020: RR 11.17%, CDR 3.10/1000 전체 검사, ICR 1.57/1000 음성 검사. 분모를 맞춰 환산한 유효 사전확률 약 0.449%.'},
  kncsp09:{se:67.30,sp:82.93,prev:0.21540,n:'KNCSP 2009: RR 17.18%, CDR 1.45/1000 전체 검사, ICR 0.85/1000 음성 검사. 환산한 유효 사전확률 약 0.215%.'},
  abcs:{se:86.5,sp:81.1,prev:0.309,n:'ABCS-K 2005-2010: 공표값을 같은 방식으로 환산한 유효 사전확률 약 0.309%.'},
  ideal:{se:99,sp:99,prev:0.44946,n:'가상 검사: 민감도와 특이도를 각각 99%로 둔 교육용 예시.'}
};

async function post(path, body){
  const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok) throw new Error(await response.text());
  return response.json();
}
function api(){
  return {
    bayes:(prevalence,sensitivity,specificity)=>post('bayes',{prevalence,sensitivity,specificity}),
    roc:(separation,cutoff,prevalence,fn_weight)=>post('roc',{separation,cutoff,prevalence,fn_weight}),
    bias:(lead,slow,nonprogressive,effect,test)=>post('bias',{lead,slow,nonprogressive,effect,...test})
  };
}
function setLogSlider(id,pct){ $(id).value=Math.log10(pct/100); }
function prepCanvas(cv){
  const d=window.devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;
  cv.width=w*d; cv.height=h*d;
  const c=cv.getContext('2d'); c.setTransform(d,0,0,d,0,0);
  return {c,w,h};
}

async function renderBayes(){
  const prev=Math.pow(10,+$('prev').value),se=+$('se').value/100,sp=+$('sp').value/100;
  $('vPrev').textContent=(prev*100).toFixed(prev<.001?4:3)+'%';
  $('vSe').textContent=(se*100).toFixed(1)+'%'; $('vSp').textContent=(sp*100).toFixed(1)+'%';
  const r=await api().bayes(prev,se,sp), scale=sampleSize()/r.N;
  const {TP,FN,TN,FP,D}=Object.fromEntries(['TP','FN','TN','FP','D'].map(key=>[key,r[key]*scale]));
  $('sampleHeading').textContent=sampleLabel()+'명으로 환산한 결과';
  $('kPPV').textContent=(r.ppv*100).toFixed(2)+'%'; $('kNPV').textContent=(r.npv*100).toFixed(2)+'%';
  $('kPos').textContent=(TP+FP).toFixed(1)+'건'; $('kFP').textContent=FP.toFixed(1)+'건';
  const pctOf=n=>(n/sampleSize()*100).toFixed(2);
  const cell=(cls,name,n,sub)=>'<td class="'+cls+'"><h4>'+name+'</h4><div class="n">'+n.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2})+'<span class="pc"> (약 '+pctOf(n)+'%)</span></div><div class="s">'+sub+'</div></td>';
  $('cm').innerHTML='<tr><th></th><th>검사 양성</th><th>검사 음성</th></tr><tr><td>실제 병 있음</td>'+cell('tp','진짜 양성',TP,'병 있음 · 검사 양성')+cell('fn','위음성',FN,'병 있음 · 검사 음성')+'</tr><tr><td>실제 병 없음</td>'+cell('fp','위양성',FP,'병 없음 · 검사 양성')+cell('tn','진짜 음성',TN,'병 없음 · 검사 음성')+'</tr>';
  $('bayesNote').innerHTML='양성 판정 약 <b>'+(TP+FP).toFixed(1)+'건</b> 가운데 진짜 양성은 <b>'+TP.toFixed(2)+'건</b>입니다. 진짜 양성 1건당 위양성은 약 <b class="big">'+(FP/Math.max(TP,1e-9)).toFixed(1)+'건</b>입니다.';
  drawPPV(r.curve,prev,r.ppv);
  if($('p-retest').style.display!=='none')renderRetest();
}

function drawPPV(curve,prev,ppv){
  const {c,w,h}=prepCanvas($('cPPV')),L=52,R=18,T=18,B=38; c.clearRect(0,0,w,h);
  c.strokeStyle='#dce8e6'; c.lineWidth=1;
  for(let y=0;y<=1;y+=.25){const py=T+(1-y)*(h-T-B);c.beginPath();c.moveTo(L,py);c.lineTo(w-R,py);c.stroke();c.fillStyle='#6e8388';c.font='11px system-ui';c.textAlign='right';c.fillText(Math.round(y*100)+'%',L-7,py+4);}
  c.strokeStyle='#2f9d8f';c.lineWidth=2.6;c.beginPath();curve.forEach(([x,y],i)=>{const px=L+(x+4)/3.7*(w-L-R),py=T+(1-y)*(h-T-B);i?c.lineTo(px,py):c.moveTo(px,py);});c.stroke();
  const px=L+(Math.log10(prev)+4)/3.7*(w-L-R),py=T+(1-ppv)*(h-T-B);c.fillStyle='#df7b67';c.beginPath();c.arc(px,py,5,0,Math.PI*2);c.fill();
  c.fillStyle='#5f777c';c.font='11px system-ui';c.textAlign='center';[-4,-3,-2,-1,-.3].forEach(v=>c.fillText((10**v*100).toFixed(v<-2?2:1)+'%',L+(v+4)/3.7*(w-L-R),h-13));c.fillText('질병 비율(로그 눈금)',(L+w-R)/2,h-1);
}

async function drawROC(){
  const d=+$('dp').value,cut=+$('cut').value,prev=10**(+$('prev2').value),W=+$('wgt').value;
  $('vD').textContent=d.toFixed(2);$('vCut').textContent=cut.toFixed(2);$('vPrev2').textContent=(prev*100).toFixed(prev<.001?4:3)+'%';$('vW').textContent=W;
  const r=await api().roc(d,cut,prev,W),best=r.best;
  $('rSe').textContent=(r.se*100).toFixed(1)+'%';$('rSp').textContent=(r.sp*100).toFixed(1)+'%';$('rAUC').textContent=r.auc.toFixed(3);$('rCost').textContent=r.cost.toFixed(1);
  const {c,w,h}=prepCanvas($('cROC')),L=48,R=22,T=18,B=38;c.clearRect(0,0,w,h);c.strokeStyle='#dce8e6';
  for(let z=0;z<=1;z+=.25){const x=L+z*(w-L-R),y=T+(1-z)*(h-T-B);c.beginPath();c.moveTo(x,T);c.lineTo(x,h-B);c.stroke();c.beginPath();c.moveTo(L,y);c.lineTo(w-R,y);c.stroke();}
  c.strokeStyle='#b7c9cd';c.setLineDash([5,5]);c.beginPath();c.moveTo(L,h-B);c.lineTo(w-R,T);c.stroke();c.setLineDash([]);c.strokeStyle='#4f8fd8';c.lineWidth=2.6;c.beginPath();r.curve.forEach(([f,s],i)=>{const x=L+f*(w-L-R),y=T+(1-s)*(h-T-B);i?c.lineTo(x,y):c.moveTo(x,y);});c.stroke();
  const dot=(se,sp,col)=>{c.fillStyle=col;c.beginPath();c.arc(L+(1-sp)*(w-L-R),T+(1-se)*(h-T-B),5,0,Math.PI*2);c.fill();};dot(r.se,r.sp,'#df7b67');dot(best.se,best.sp,'#2f9d8f');
  c.font='11px system-ui';c.textAlign='left';[['#df7b67','현재 기준값'],['#2f9d8f','비용 최소 기준값']].forEach(([col,t],i)=>{const lx=w-R-128,ly=h-B-44+i*20;c.fillStyle=col;c.beginPath();c.arc(lx,ly,5,0,Math.PI*2);c.fill();c.fillStyle='#24434a';c.fillText(t,lx+11,ly+4);});
  c.fillStyle='#61777d';c.font='11px system-ui';c.textAlign='center';c.fillText('위양성률 (1-특이도)',(L+w-R)/2,h-5);
  $('rocNote').innerHTML='현재 설정에서 비용 최소 기준값은 <b>'+best.x.toFixed(2)+'</b> (민감도 '+(best.se*100).toFixed(1)+'%, 특이도 '+(best.sp*100).toFixed(1)+'%)입니다.';
}

async function runBias(){
  const lead=+$('lead').value,slow=+$('slow').value/100,non=+$('non').value/100,eff=+$('eff').value/100;
  $('vLead').textContent=lead.toFixed(1)+'년';$('vSlow').textContent=(slow*100).toFixed(0)+'%';$('vNon').textContent=(non*100).toFixed(0)+'%';$('vEff').textContent=(eff*100).toFixed(0)+'%';
  const se=+$('se').value/100,sp=+$('sp').value/100,linked=$('sameTest').checked;
  const test={prevalence:10**(+$('prev').value),sensitivity:se,specificity:sp,sensitivity2:linked?se:+$('se2').value/100,specificity2:linked?sp:+$('sp2').value/100,population:sampleSize()};
  const [r,r0]=await Promise.all([api().bias(lead,slow,non,eff,test),api().bias(lead,slow,non,0,test)]);
  $('leadMetric').innerHTML=(r.s5Effect*100).toFixed(1)+'% <span class="arrow">→</span> '+(r.leadSurvival*100).toFixed(1)+'%';$('leadText').textContent='사망 시점 분포는 그대로 두고 진단 시점만 '+lead.toFixed(1)+'년 앞당긴 모형입니다.';
  $('lengthMetric').innerHTML=(r.baseMix*100).toFixed(1)+'% <span class="arrow">→</span> '+(r.screenMix*100).toFixed(1)+'%';$('lengthText').textContent='느린 종양 비율은 전체 '+(slow*100).toFixed(0)+'% → 검진 발견암 '+(r.slowShare*100).toFixed(1)+'%입니다.';
  $('overMetric').innerHTML=(r.s5Effect*100).toFixed(1)+'% <span class="arrow">→</span> '+(r.overSurvival*100).toFixed(1)+'%';$('overText').textContent='비진행성 병변이 추가 진단되면 분모와 생존자 수가 함께 늘어납니다.';
  $('comboMetric').innerHTML=(r.s5Effect*100).toFixed(1)+'% <span class="arrow">→</span> '+(r.combinedSurvival*100).toFixed(1)+'%';$('comboText').textContent='모든 진행암 인원을 대상으로 선행시간과 과잉진단을 동시에 적용한 5년 생존율입니다. 각 편향 효과를 단순히 더한 값이 아니라 서로 맞물려 계산합니다.';
    const survMax=Math.max(...r.pairs.flat(),...r0.pairs.flat(),1e-9)*1.2;
  drawBias('cBias','5년 생존율 (%)',r.pairs,r0.pairs,survMax);
  drawBiasFixed('cMort');$('biasNote').innerHTML='<b>암 진단 인원 '+r.diagnosed.toFixed(1)+'명</b> (검진 '+sampleLabel()+'명 중 1·2차 검사 모두 양성 '+r.positiveBoth.toFixed(1)+'명, 그중 실제 암). '+(eff===0?'<b>실제 5년 암사망 위험 감소를 0%로 두었습니다.</b> ':'<b>진행암의 5년 사망위험 감소 효과를 반영했습니다.</b> ')+'편향에 따른 생존율 상승과 실제 사망위험 감소를 구분해 해석하세요.';
}

function yTitle(c,text,T,h,B){c.save();c.translate(13,(T+h-B)/2);c.rotate(-Math.PI/2);c.textAlign='center';c.fillStyle='#61777d';c.font='11px system-ui';c.fillText(text,0,0);c.restore();}

function drawBias(canvasId,yLabel,pairs,pairs0,yMax=100){
  const {c,w,h}=prepCanvas($(canvasId)),L=62,R=26,T=30,B=54,labs=['선행시간','길이 편향','과잉진단','세 편향 합산'],cols=['#4f8fd8','#2f9d8f','#df7b67','#7a5cc4'];c.clearRect(0,0,w,h);
  for(let y=0;y<=100;y+=25){const py=T+(1-y/100)*(h-T-B);c.strokeStyle='#e1ebea';c.beginPath();c.moveTo(L,py);c.lineTo(w-R,py);c.stroke();c.fillStyle='#75878b';c.font='10px system-ui';c.textAlign='right';c.fillText((yMax*y/100).toFixed(yMax<10?3:0)+'%',L-6,py+3);}
  const gap=(w-L-R)/4;pairs.forEach((pair,i)=>{const bw=gap*.22,x=L+i*gap+gap*.1;[[pairs0[i][0],'#c4d0d3','기준(0%)'],[pair[0],'#8fa3a8','현재 설정'],[pair[1],cols[i],'편향 후']].forEach((z,j)=>{const xx=x+j*bw*1.3,bh=(h-T-B)*z[0]/yMax;c.fillStyle=z[1];c.fillRect(xx,h-B-bh,bw,bh);c.fillStyle='#24434a';c.font='9px system-ui';c.textAlign='center';c.fillText(z[0].toFixed(yMax<10?3:1)+'%',xx+bw/2,h-B-bh-5);c.fillText(z[2],xx+bw/2,h-B+14);c.font='10px system-ui';});c.fillText(labs[i],L+i*gap+gap/2,h-B+32);});
  yTitle(c,yLabel,T,h,B);
}

/* 편향을 보정한 버전이 들어올 자리. 지금은 틀만 둔다. */
function drawBiasFixed(canvasId){
  const {c,w,h}=prepCanvas($(canvasId));c.clearRect(0,0,w,h);
  c.fillStyle='#75878b';c.font='13px system-ui';c.textAlign='center';c.fillText('편향을 보정한 결과는 준비 중입니다',w/2,h/2);
}

function bind(){
  document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tabs button').forEach(x=>x.setAttribute('aria-pressed',x===b));['bayes','retest','roc','bias'].forEach(t=>$('p-'+t).style.display=t===b.dataset.t?'grid':'none');if(b.dataset.t==='retest')renderRetest();if(b.dataset.t==='roc')drawROC();if(b.dataset.t==='bias')runBias();});
  document.querySelectorAll('[data-p]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-p]').forEach(x=>x.classList.remove('on'));b.classList.add('on');const p=PRESETS[b.dataset.p];$('se').value=p.se;$('sp').value=p.sp;setLogSlider('prev',p.prev);$('srcNote').textContent=p.n;renderBayes();});
  ['prev','se','sp'].forEach(id=>$(id).oninput=renderBayes);['dp','cut','prev2','wgt'].forEach(id=>$(id).oninput=drawROC);['lead','slow','non','eff'].forEach(id=>$(id).oninput=runBias);
  addEventListener('resize',()=>{renderBayes();if($('p-roc').style.display==='grid')drawROC();if($('p-bias').style.display==='grid')runBias();});
  $('sampleSize').onchange=()=>{renderBayes();if(retestData)drawRetest();};
  $('retestTarget').onchange=()=>{if(retestData)drawRetest();};
  ['sameTest','se2','sp2'].forEach(id=>$(id).oninput=renderRetest);
  const saved=loadState();
  restoreState(saved);
  const pk=saved.preset&&PRESETS[saved.preset]?saved.preset:'kncsp20';
  document.querySelectorAll('[data-p]').forEach(x=>x.classList.toggle('on',x.dataset.p===pk));
  $('srcNote').textContent=PRESETS[pk].n;renderBayes();
  if(saved.tab&&saved.tab!=='bayes'){const tb=document.querySelector('.tabs button[data-t="'+saved.tab+'"]');if(tb)tb.click();}
  document.addEventListener('input',saveState);document.addEventListener('change',saveState);
  $('resetTab').onclick=()=>{
    const panel=['bayes','retest','roc','bias'].map(t=>$('p-'+t)).find(el=>el.style.display!=='none');
    if(!panel)return;
    panel.querySelectorAll('input[id],select[id]').forEach(el=>{
      if(el.type==='checkbox')el.checked=el.defaultChecked;
      else if(el.tagName==='SELECT')Array.from(el.options).forEach(o=>{if(o.defaultSelected)el.value=o.value;});
      else el.value=el.defaultValue;
    });
    if(panel.id==='p-bayes'){
      document.querySelectorAll('[data-p]').forEach(x=>x.classList.toggle('on',x.dataset.p==='kncsp20'));
      $('srcNote').textContent=PRESETS.kncsp20.n;
      const s=loadState();s.preset='kncsp20';saveState(null,s);
    }
    panel.querySelectorAll('input[id],select[id]').forEach(el=>{el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
  };
  document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-p],.tabs button');if(!b)return;
    const s=loadState();if(b.dataset.p)s.preset=b.dataset.p;else s.tab=b.dataset.t;setTimeout(()=>saveState(null,s),0);});
}

/* 입력값 localStorage 저장·복원 */
const STATE_KEY='diag-lab-state-v1';
function loadState(){try{return JSON.parse(localStorage.getItem(STATE_KEY))||{};}catch(e){return {};}}
function saveState(_,base){
  const s=base||loadState();s.v=s.v||{};
  document.querySelectorAll('input[id],select[id]').forEach(el=>{s.v[el.id]=el.type==='checkbox'?el.checked:el.value;});
  try{localStorage.setItem(STATE_KEY,JSON.stringify(s));}catch(e){}
}
function restoreState(s){
  Object.entries(s.v||{}).forEach(([id,val])=>{
    const el=document.getElementById(id);if(!el)return;
    if(el.type==='checkbox')el.checked=!!val;else el.value=val;
  });
}

window.addEventListener('DOMContentLoaded',bind);

let retestData=null, retestRequest=0;
const retestPct = v => v===null ? '정의되지 않음' : (v*100).toFixed(4)+'%';
async function renderRetest(){
  const request=++retestRequest;
  const prevalence=10**(+$('prev').value),sensitivity=+$('se').value/100,specificity=+$('sp').value/100;
  const linked=$('sameTest').checked;
  if(linked){$('se2').value=$('se').value;$('sp2').value=$('sp').value;}
  $('se2').disabled=linked;$('sp2').disabled=linked;
  const sensitivity2=linked?sensitivity:+$('se2').value/100,specificity2=linked?specificity:+$('sp2').value/100;
  $('vSe2').textContent=(sensitivity2*100).toFixed(2)+'%';$('vSp2').textContent=(specificity2*100).toFixed(2)+'%';
  $('retestSettings').textContent='검사 전 위암 확률 '+retestPct(prevalence)+' · 1차 민감도 '+(sensitivity*100).toFixed(2)+'% · 특이도 '+(specificity*100).toFixed(2)+'%';
  try{
    const result=await post('retest',{prevalence,sensitivity,specificity,sensitivity2,specificity2});
    if(request!==retestRequest)return;
    retestData=result;$('retestError').textContent='';drawRetest();
  }catch(error){if(request!==retestRequest)return;$('retestError').textContent='계산하지 못했습니다. 설정을 변경하거나 다시 시도해 주세요.';$('retestJourney').innerHTML='';$('retestTable').innerHTML='';$('retestNote').textContent='';}
}
function drawRetest(){
  const target=$('retestTarget').value,raw={...retestData,branches:retestData.branches.map(x=>({...x,count:x.count*sampleSize()/1000,diseased:x.diseased*sampleSize()/1000}))},branches=[];
  let tested=0;
  for(const first of [true,false]){
    const group=raw.branches.filter(x=>x.first===first);
    if(target==='all'||(target==='positive'&&first)||(target==='negative'&&!first)){
      branches.push(...group);tested+=group.reduce((sum,x)=>sum+x.count,0);
    }else{
      const probability=group.reduce((sum,x)=>sum+x.probability,0);
      branches.push({first,second:null,firstPosterior:group[0].firstPosterior,
        posterior:group[0].firstPosterior,probability,count:sampleSize()*probability,
        diseased:group.reduce((sum,x)=>sum+x.diseased,0)});
    }
  }
  const r={...raw,branches};
  const sign=v=>v?'양성':'음성';
  $('retestPopulation').textContent=sampleLabel()+'명 기준 · 2차 검사 대상 '+tested.toFixed(3)+'명 · 재검사 미실시 '+(sampleSize()-tested).toFixed(3)+'명 · 총 검사 횟수 '+(sampleSize()+tested).toFixed(3)+'회';
  const find=(f,s)=>raw.branches.find(x=>x.first===f&&x.second===s);
  const inv=p=>p===null?null:1-p;
  const cards=[['1차 양성예측도 (PPV)','1차 양성 → 실제 위암',find(true,true).firstPosterior],['1차 음성예측도 (NPV)','1차 음성 → 실제 위암 아님',inv(find(false,true).firstPosterior)],['2차 양성예측도 (PPV)','1·2차 모두 양성 → 실제 위암',find(true,true).posterior],['2차 음성예측도 (NPV)','1·2차 모두 음성 → 실제 위암 아님',inv(find(false,false).posterior)]];
  $('retestJourney').innerHTML='<div class="split3" style="grid-template-columns:repeat(2,minmax(0,1fr))">'+cards.map(([label,desc,p])=>'<div class="mini"><h4>'+label+'</h4><div style="font-size:22px;font-weight:900">'+retestPct(p)+'</div><div class="hint">'+desc+'</div><div style="height:8px;background:#e5f6f2;border-radius:6px;margin-top:10px"><div style="height:100%;border-radius:6px;background:var(--mint);width:'+(p===null?0:p*100)+'%"></div></div></div>').join('')+'</div>';
  $('retestTable').innerHTML='<tr><th>결과 경로</th><th>경로 발생 확률</th><th>예상 인원 / '+sampleLabel()+'명</th></tr>'+r.branches.map(x=>'<tr><td>'+sign(x.first)+' → '+(x.second===null?'재검사 미실시':sign(x.second))+'</td><td>'+retestPct(x.probability)+'</td><td>'+x.count.toFixed(3)+'명</td></tr>').join('');
}

/* 슬라이더 값 숫자 클릭 → 직접 입력 */
window.addEventListener('DOMContentLoaded',()=>{
  const LOG=['prev','prev2'];
  document.querySelectorAll('label .val').forEach(span=>{
    const label=span.closest('label');
    const slider=label&&(label.htmlFor?document.getElementById(label.htmlFor):label.nextElementSibling);
    if(!slider||slider.type!=='range')return;
    span.classList.add('editable');span.title='클릭해서 직접 입력';
    span.addEventListener('click',()=>{
      if(span.querySelector('input'))return;
      const old=span.textContent;
      const box=document.createElement('input');
      box.type='text';box.inputMode='decimal';box.className='valedit';box.value=parseFloat(old);
      let done=false;
      const finish=ok=>{
        if(done)return;done=true;
        const raw=parseFloat(String(box.value).replace(/,/g,'').replace('%',''));
        span.textContent=old;
        if(!ok||!isFinite(raw))return;
        const isLog=LOG.includes(slider.id);
        if(isLog&&raw<=0)return;
        let v=isLog?Math.log10(raw/100):raw;
        v=Math.min(+slider.max,Math.max(+slider.min,v));
        slider.value=v;
        slider.dispatchEvent(new Event('input',{bubbles:true}));
        slider.dispatchEvent(new Event('change',{bubbles:true}));
      };
      box.addEventListener('keydown',e=>{if(e.key==='Enter')finish(true);else if(e.key==='Escape')finish(false);});
      box.addEventListener('blur',()=>finish(true));
      box.addEventListener('click',e=>e.stopPropagation());
      span.textContent='';span.appendChild(box);box.focus();box.select();
    });
  });
});
