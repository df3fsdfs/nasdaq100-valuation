/* Public presentation only. Scores and signal states are computed privately. */
(() => {
  const $=id=>document.getElementById(id);
  const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!=null)x.textContent=String(text);if(cls)x.className=cls;return x;};
  const fmt=(v,d=2)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:d}):'—';
  const sign=v=>typeof v==='number'?(v>0?'+':'')+fmt(v):'—';
  const kst=t=>t?new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'—';
  const load=async url=>{const r=await fetch(url+'?v='+Date.now(),{cache:'no-store'});if(!r.ok)throw Error('snapshot unavailable');return r.json();};
  const link=(name,url)=>{const a=el('a',name);if(/^https?:\/\//.test(url||'')){a.href=url;a.target='_blank';a.rel='noopener noreferrer';}return a;};
  const state=v=>v===true?'충족':v===false?'미충족':'확인 대기';
  const drop=v=>v==null?'확인 대기':v===2?'2차 신호':v===1?'1차 신호':'미발생';
  const badge=(text,on)=>el('span',text,'badge '+(on===true?'on':on===false?'off':'wait'));
  const layout=title=>({paper_bgcolor:'#0f2033',plot_bgcolor:'#0f2033',font:{color:'#b8cbe2'},margin:{l:46,r:12,t:15,b:55},xaxis:{gridcolor:'#233d56'},yaxis:{gridcolor:'#233d56',title},legend:{orientation:'h',y:-.25},hovermode:'x unified'});
  const plot=(id,traces,title,extra={})=>{if(typeof Plotly!=='undefined'&&traces.length)Plotly.newPlot(id,traces,{...layout(title),...extra},{responsive:true,displayModeBar:false});};
  function activityHistory(activity){
    const series=['SOXL','TQQQ'].map((name,i)=>({name,color:['#ffa44e','#6ea8ff'][i],rows:(activity[name]?.history||[]).filter(r=>Number.isFinite(r.score))}));
    const dates=[...new Set(series.flatMap(s=>s.rows.map(r=>r.date)))].sort();
    const status=$('activity-range-status');
    if(!dates.length){status.textContent='공개된 과거 관측값을 기다리는 중이야.';return;}
    const buttons=[...document.querySelectorAll('[data-activity-range]')];
    const end=dates.at(-1);
    const toggles=[...document.querySelectorAll('[data-activity-price]')];
    toggles.forEach(toggle=>{
      toggle.disabled=!series.find(s=>s.name===toggle.dataset.activityPrice)?.rows.some(row=>Number.isFinite(row.close));
    });
    let activeButton=buttons[0];
    function draw(button){
      activeButton=button;
      const period=button.dataset.activityRange;
      let start=dates[0];
      if(period==='20')start=dates.at(-20)||start;
      else if(period!=='all'){
        const cutoff=new Date(end+'T00:00:00Z');
        const day=cutoff.getUTCDate();
        cutoff.setUTCDate(1);
        cutoff.setUTCMonth(cutoff.getUTCMonth()-Number(period));
        const limit=new Date(Date.UTC(cutoff.getUTCFullYear(),cutoff.getUTCMonth()+1,0)).getUTCDate();
        cutoff.setUTCDate(Math.min(day,limit));
        start=cutoff.toISOString().slice(0,10);
      }
      const selected=dates.filter(d=>d>=start);
      const traces=series.map(s=>{
        const scores=new Map(s.rows.map(r=>[r.date,r.score]));
        return {name:s.name,x:selected,y:selected.map(d=>scores.get(d)??null),mode:'lines',connectgaps:false,line:{color:s.color,width:2}};
      });
      const returns=[];
      for(const toggle of toggles){
        if(!toggle.checked||toggle.disabled)continue;
        const s=series.find(item=>item.name===toggle.dataset.activityPrice);
        const closes=new Map(s.rows.map(r=>[r.date,r.close]));
        const y=selected.map(d=>Number.isFinite(closes.get(d))?closes.get(d):null);
        const base=y.find(price=>price>0);
        const last=y.findLast(price=>price>0);
        if(base&&last)returns.push(s.name+' '+sign((last/base-1)*100)+'%');
        traces.push({name:s.name+' 종가',x:selected,y,yaxis:'y2',mode:'lines',connectgaps:false,
          line:{color:s.color,width:2,dash:'dash'},customdata:y.map(v=>v!==null&&base?(v/base-1)*100:null),
          hovertemplate:'$%{y:,.4~f} · 구간 시작 대비 %{customdata:+.2f}%<extra>%{fullData.name}</extra>'});
      }
      buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
      status.textContent=selected[0]+' ~ '+end+' · '+selected.length+'거래일 · 정규장 마감 기준';
      $('activity-price-returns').textContent=returns.length?'선택 구간 종가 등락률 · '+returns.join(' / '):'';
      const showPrices=traces.some(t=>t.yaxis==='y2');
      plot('activity-history-chart',traces,'바닥관찰지수',{
        margin:{...layout('').margin,r:showPrices?60:12},
        xaxis:{type:'date',gridcolor:'#233d56'},
        yaxis2:{title:'종가 (USD)',overlaying:'y',side:'right',showgrid:false,visible:showPrices}
      });
    }
    buttons.forEach(b=>b.addEventListener('click',()=>draw(b)));
    toggles.forEach(toggle=>toggle.addEventListener('change',()=>draw(activeButton)));
    draw(buttons[0]);
  }
  function baseline(c){return '직전 '+(c.previous_date||'—')+' '+fmt(c.previous)+' → 현재 '+fmt(c.value)+' ('+sign(c.delta)+'점) · 이전 '+(c.mean_n||0)+'거래일 평균 '+fmt(c.mean)+' 대비 '+sign(c.mean_delta)+'점';}
  function transition(s){const c=s.comparison||{};return c.previous_qualified_known?'판정 '+state(c.previous_qualified)+' → '+state(s.qualified):'현재 '+state(s.qualified)+' · 이전 판정 비교 준비';}
  function changeItem(title,body,day,good){const row=el('div',null,'change-item');row.append(el('strong',title,good===true?'rise-good':good===false?'rise-bad':''),el('div',body),el('small',day||''));return row;}
  let snapshot,allSectors=false;
  function checkpoints(d){
    const box=$('change-groups');box.replaceChildren();
    for(const [id,title] of [['market','① 시장 기회 변화'],['sector','② 산업 기회 변화'],['stock','③ 종목 기회 변화'],['activity','④ 바닥관찰지수 · 공포 변화'],['short-interest-checkpoint','⑤ 공매도 잔고 변화']]){
      const section=el('section',null,'change-group');section.id=id;section.append(el('h3',title));box.append(section);
    }
    for(const item of d.insights.market_changes||[])$('market').append(changeItem(item.title,item.body,item.date,item.good));
    if(!$('market').querySelector('.change-item'))$('market').append(el('p','현재 기준상 새 변화 없음','hint'));
    for(const s of d.screen.sectors){const c=s.comparison||{};if(c.value==null)continue;
      const changed=typeof c.previous_qualified==='boolean'&&c.previous_qualified!==s.qualified;
      const listed=(d.insights.sector_changes||[]).some(x=>x.title.startsWith(s.ticker+' '));if(!changed&&!listed)continue;
      $('sector').append(changeItem(s.ticker+' '+fmt(s.score)+'점',baseline(c)+' · '+(changed?'판정 '+state(c.previous_qualified)+' → ':'현재 ')+state(s.qualified),s.date,s.qualified===true||c.delta>0));
    }
    const sectorItems=[...$('sector').querySelectorAll('.change-item')];
    if(sectorItems.length>5){sectorItems.slice(5).forEach(r=>r.classList.add('stock-more'));const button=el('button','전체 '+sectorItems.length+'개 변화 보기','tinybtn');button.onclick=()=>{$('sector').classList.toggle('expanded');button.textContent=$('sector').classList.contains('expanded')?'5개만 보기':'전체 '+sectorItems.length+'개 변화 보기';};$('sector').append(button);}
    if(!$('sector').querySelector('.change-item'))$('sector').append(el('p','현재 기준상 새 변화 없음','hint'));
    const stocks=d.screen.stock_changes||[];
    stocks.forEach((s,i)=>{const row=changeItem(s.ticker+' '+fmt(s.score)+'점 · '+sign(s.comparison?.delta)+'점',baseline(s.comparison||{})+' · '+transition(s)+' · '+s.etfs.join(' / '),s.date,s.qualified);if(i>=5)row.classList.add('stock-more');$('stock').append(row);});
    if(stocks.length>5){const button=el('button','전체 '+stocks.length+'종목 보기','tinybtn');button.onclick=()=>{$('stock').classList.toggle('expanded');button.textContent=$('stock').classList.contains('expanded')?'5개만 보기':'전체 '+stocks.length+'종목 보기';};$('stock').append(button);}
    if(!stocks.length)$('stock').append(el('p','70점 이상 대상의 비교 자료 수집 중','hint'));
    $('stock').append(el('small','현재·직전 70점 이상 종목 · 현재 ETF 편입종목 기준 과거 비교','hint'));
    for(const [symbol,x] of Object.entries(d.bottom.activity||{})){
      const row=changeItem(symbol+' '+fmt(x.score)+'점','이전 '+(x.mean_n||0)+'거래일 평균 '+fmt(x.mean_score)+'점 · 직전 '+(x.previous_date||'—')+' '+fmt(x.previous_score)+'점',x.date,x.active);
      if(x.active)row.classList.add('activity-highlight');$('activity').append(row);
    }
    for(const [key,name] of [['cnn','CNN 공포'],['crypto','크립토 공포']]){const x=d.bottom.fear?.[key];if(x)$('activity').append(changeItem(name+' '+fmt(x.value),fearCompare(x),x.date,null));}
    document.dispatchEvent(new Event('checkpoints-ready'));
    $('change-summary').textContent='시장·산업·종목의 실제 변화와 관측일을 함께 확인해 · '+kst(d.insights.generated_at);
  }
  function fearCompare(x){return '직전 '+(x.previous_date||'관측')+' '+fmt(x.previous)+' 대비 '+(x.previous!=null?sign(x.value-x.previous):'—')+'점 · 이전 '+(x.mean_n||0)+'관측 평균 '+fmt(x.mean)+' 대비 '+(x.mean!=null?sign(x.value-x.mean):'—')+'점';}
  function signals(d){
    $('bottom-time').textContent='마지막 점검 '+kst(d.generated_at)+' · 확정봉과 진행 중 봉 구분';
    const fear=$('fear-grid');fear.replaceChildren();
    for(const [key,name] of [['cnn','CNN 주식 공포·탐욕'],['crypto','크립토 공포·탐욕']]){
      const x=d.fear?.[key],card=el('div',null,'checkpoint');card.append(el('strong',name),el('div',fmt(x?.value),'fear-number'));
      if(x){card.append(el('p',fearCompare(x)),link('출처 · '+x.date,x.source));if(!x.fresh)card.append(el('small','이전 확인값 · 발표일 확인','institution-warning'));}fear.append(card);
    }
    const box=$('bottom-assets');box.replaceChildren();
    for(const [key,name] of [['NDX','나스닥100 · NAS100'],['BTC','비트코인 · BTC']]){
      const a=d.assets?.[key],section=el('section',null,'checkpoint');section.append(el('h3',name));
      if(!a){section.append(el('p','자료 수집 대기'));box.append(section);continue;}
      const stale=!a.fresh||Date.now()-Date.parse(d.generated_at)>30*3600000;
      if(stale)section.append(el('p','갱신 지연 · 마지막 확정 일봉 '+a.daily_date,'institution-warning'));
      for(const [tf,label] of [['D','일봉'],['W','주봉'],['M','월봉']]){
        const t=a.timeframes?.[tf];if(!t)continue;const c=t.confirmed,current=t.latest,card=el('div',null,'tfcard');card.append(el('h4',label));
        card.append(el('p','확정 줍줍신호 · '+c.date+' '),badge(stale?'갱신 대기':c.signals.buy?'발생':'미발생',stale?null:c.signals.buy));
        card.append(el('p',(t.forming?'진행 중 · 마감 전 변동 가능':'마감 완료')+' · '+current.date+' '),badge(stale?'갱신 대기':current.signals.buy?'발생':'미발생',stale?null:current.signals.buy));
        card.append(el('p','상대신호 '+state(c.relative_signal)+' · 급락신호 '+drop(c.drop_signal)));
        const details=el('details',null,'signal-details');details.append(el('summary','유형별 신호 보기'));
        for(const [k,title] of [['sharp','급락형'],['normal','일반형'],['time','기간형'],['restricted','재상승형']])details.append(el('p',title+' · '+(stale?'갱신 대기':c.signals[k]?'발생':'미발생')));
        details.append(el('p','최근 확정 줍줍신호 '+(c.last_buy_date||'관측 이력 내 없음')));card.append(details);section.append(card);
      }box.append(section);
    }
    const activity=$('signal-activity');activity.replaceChildren();
    for(const [symbol,x] of Object.entries(d.activity||{})){
      const card=el('div',null,'checkpoint '+(x.active?'activity-highlight':''));card.append(el('strong',symbol+' 바닥관찰지수'),el('div',fmt(x.score)+'점','fear-number'),el('p','이전 '+(x.mean_n||0)+'거래일 평균 '+fmt(x.mean_score)+'점'),el('small',x.date+' 관측 · 평균 구간 '+(x.mean_start||'—')+'~'+(x.mean_end||'—')));card.append(el('p',x.mean20_n===20&&x.mean20!=null?'직전 20거래일 평균 '+fmt(x.mean20)+'점':'20거래일 평균 · 관측 부족 ('+(x.mean20_n||0)+'/20)'));if(x.mean20_start)card.append(el('small',x.mean20_start+'~'+x.mean20_end));activity.append(card);
    }
  }
  function tableRows(rows,id,isStock=false){
    const body=$(id);body.replaceChildren();
    for(const s of rows){const tr=el('tr');if(s.qualified)tr.className='qualified-row';const title=el('td');
      if(!isStock){const button=el('button',s.name+' ('+s.ticker+') ▾','table-button');button.onclick=()=>openEtf(s.ticker);title.append(button);}else title.textContent=s.ticker;
      tr.append(title,el('td',fmt(s.score),'score-cell '+(s.score>=70?'lime':'')),el('td',sign(s.comparison?.delta)),el('td',state(s.qualified)),el('td',state(s.relative_signal)),el('td',drop(s.drop_signal)));
      if(isStock)tr.append(el('td',fmt(s.weight_pct)+'%'));
      const price=el('td','$'+fmt(s.price));price.dataset.quoteSymbol=s.ticker;tr.append(price,el('td',s.date||'—'));body.append(tr);
    }
  }
  function renderSectors(){const sectors=snapshot.screen.sectors;tableRows(allSectors?sectors:sectors.slice(0,5),'sectorrows');$('showallsectors').textContent=allSectors?'TOP 5만 보기':'전체 산업 보기';$('sectorstatus').textContent='산업 '+sectors.length+'개 · 70점 이상 '+sectors.filter(x=>x.score>=70).length+'개 · 판정 충족 '+sectors.filter(x=>x.qualified).length+'개';}
  function openEtf(ticker){
    const group=snapshot.screen.top_etf_holdings.find(x=>x.etf===ticker);$('etfdetail').style.display='block';$('etftitle').textContent=ticker+' 구성종목 기회';
    const rows=(group?.holdings||[]).map(h=>({...snapshot.screen.stock_observations[h.ticker],...h}));tableRows(rows,'etfrows',true);
    $('etfstatus').textContent='비중 5% 이상 · '+(group?.holdings_source||'공식 편입비중 확인 중')+' · 점수와 판정은 각 종목 관측일 기준';
    $('etfdetail').scrollIntoView({behavior:'smooth',block:'start'});if(window.refreshLiveQuotes)window.refreshLiveQuotes();
  }
  function meter(prefix,value){$(prefix+'score').textContent=fmt(value);$(prefix+'pin').style.left=(typeof value==='number'?value:50)+'%';}
  function sentimentChart(s){
    const rows=(s.history||[]).filter(r=>r.date>='2020-01-01').sort((a,b)=>a.date.localeCompare(b.date));
    if(!rows.length)return;
    const first=rows[0].date,last=rows.at(-1).date,start=$('sent-start'),end=$('sent-end');
    for(const input of [start,end]){input.min=first;input.max=last;}
    const draw=(from,to)=>{
      if(!from||!to||from>to){$('sent-range-status').textContent='시작일과 종료일을 확인해.';return;}
      const selected=rows.filter(r=>r.date>=from&&r.date<=to);
      if(!selected.length){$('sent-range-status').textContent='선택한 기간에 관측값이 없어.';return;}
      start.value=from;end.value=to;
      plot('sentchart',[['equity','증시','#6ea8ff'],['crypto','크립토','#ffa44e']].map(([key,name,color])=>({x:rows.map(r=>r.date),y:rows.map(r=>r[key]),name,mode:'lines',line:{color,width:2},connectgaps:true,customdata:rows.map(r=>r.kind==='reconstructed'?'과거 복원값':'실제 기록'),hovertemplate:'%{x}<br>%{y:.1f}점 · %{customdata}<extra>'+name+'</extra>'})),'점수',{xaxis:{type:'date',range:[from,to],gridcolor:'#233d56',rangeslider:{visible:true,thickness:.12}},yaxis:{range:[0,100],gridcolor:'#233d56'},margin:{l:42,r:12,t:15,b:95},legend:{orientation:'h',y:-.5}});
      const rebuilt=selected.filter(r=>r.kind==='reconstructed').length;
      $('sent-range-status').textContent=selected[0].date+' ~ '+selected.at(-1).date+' · '+selected.length+'개 관측'+(rebuilt?' · 과거 복원 '+rebuilt+'개':'')+' · 전체 제공 '+first+'부터';
    };
    const preset=value=>{
      let from;
      if(value==='20d')from=rows.slice(-20)[0].date;
      else if(value==='all')from=first;
      else{const date=new Date(last+'T00:00:00Z');if(value==='3m')date.setUTCMonth(date.getUTCMonth()-3);else date.setUTCFullYear(date.getUTCFullYear()-(value==='1y'?1:3));from=date.toISOString().slice(0,10);if(from<first)from=first;}
      draw(from,last);
      document.querySelectorAll('[data-sent-range]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sentRange===value)));
    };
    document.querySelectorAll('[data-sent-range]').forEach(b=>b.onclick=()=>preset(b.dataset.sentRange));
    $('sent-apply').onclick=()=>{draw(start.value,end.value);document.querySelectorAll('[data-sent-range]').forEach(b=>b.setAttribute('aria-pressed','false'));};
    $('sent-history-note').textContent=s.history_note||'';
    preset('20d');
  }
  function market(d){
    $('updated').textContent='지표·점수 기준일 '+(d.screen.observation_date||'—')+' 정규장 · 재계산 '+kst(d.screen.scored_at)+' · 최신 시세는 별도';
    meter('eq',d.sentiment.equity);meter('cr',d.sentiment.crypto);meter('cnn',d.bottom.fear?.cnn?.value);
    $('eqlabel').textContent='100에 가까울수록 기회';$('crlabel').textContent='100에 가까울수록 기회';$('cnnlabel').textContent=fearCompare(d.bottom.fear?.cnn||{});
    sentimentChart(d.sentiment);
    plot('indiceschart',Object.values(d.screen.market_indices||{}).filter(s=>s.rows?.length).map(s=>({name:s.name,x:s.rows.map(r=>r.date),y:s.rows.map(r=>r.close/s.rows[0].close*100),mode:'lines'})),'첫 관측일=100');
    const risk=$('risk-rows');risk.replaceChildren();
    for(const key of ['hy','vix','skew','yield10']){const x=d.insights.risk?.[key];if(!x)continue;const card=el('div',null,'kpi');card.append(el('span',x.name),el('strong',fmt(x.value)+(key==='hy'?'%p':key==='yield10'?'%':'')));const small=el('small','직전 '+x.previous_date+' '+fmt(x.previous)+' 대비 '+sign(x.delta)+' · 이전 '+x.mean_n+'관측 평균 '+fmt(x.mean)+' 대비 '+sign(x.mean_delta)+' · '+x.date);small.className='risk-mini';card.append(small);risk.append(card);}
    const net=d.insights.liquidity?.net;$('weekly-net').textContent=net?'순유동성 '+fmt(net.value,3)+'조 달러 · 전주 '+sign(net.delta)+' · 이전 '+net.mean_n+'주 평균 대비 '+sign(net.mean_delta)+' · '+net.date:'';
    renderSectors();
  }
  function cycles(d){
    const colors={USA:'#6ea8ff',G7:'#c299ff',Korea:'#ff8a9d',G20:'#f2bd6a'},names={USA:'미국',G7:'G7',Korea:'한국',G20:'G20'};
    const series=d.cli.series||{};
    const keys=['USA','G7','Korea','G20'].filter(k=>series[k]?.rows?.length);
    const month=date=>Number(date.slice(0,4))*12+Number(date.slice(5,7));
    const latest=Math.max(...keys.map(k=>month(series[k].rows.at(-1).date)));
    const charts=[
      ['cli-level-chart','rows','경기선행지수'],
      ['clichart','acceleration','가속도'],
      ['cli-acceleration-change-chart','acceleration_change','가속도의 가속도'],
    ];
    const buttons=[...$('cli-periods').querySelectorAll('button')];
    function show(selected){
      const months=Number(selected.dataset.months);
      const start=months?latest-months+1:-Infinity;
      for(const button of buttons){
        const active=button===selected;
        button.classList.toggle('active',active);
        button.setAttribute('aria-pressed',String(active));
      }
      for(const [id,field,title] of charts){
        const traces=keys.map(k=>{
          const rows=(series[k][field]||[]).filter(r=>month(r.date)>=start);
          return {name:names[k],x:rows.map(r=>r.date),y:rows.map(r=>r.value),
                  mode:months&&months<=12?'lines+markers':'lines',line:{color:colors[k],width:2}};
        });
        plot(id,traces,title,{xaxis:{type:'date',gridcolor:'#233d56'},
          yaxis:{title,gridcolor:'#233d56',zeroline:field!=='rows',zerolinecolor:'#ddd'}});
      }
    }
    for(const button of buttons)button.addEventListener('click',()=>show(button));
    show(buttons.find(button=>button.getAttribute('aria-pressed')==='true')||buttons.at(-1));
    const box=$('cli-analysis');box.replaceChildren();
    for(const [k,x] of Object.entries(d.insights.cli||{})){
      if(!x)continue;
      const card=el('div',null,'cli-card');card.append(el('strong',(names[k]||k)+' · '+x.date),el('p',x.interpretation));box.append(card);
    }
  }
  function flowView(data) {
    const root=$('flow-body'),tabs=$('flow-tabs');
    if(!root)return;
    const add=(p,t,v,c)=>{const n=el(t,v,c);p.append(n);return n};
    const note=(p,v)=>add(p,'div',v,'fnote');
    const num=(v,u='%')=>v==null?'—':(v>0?'+':'')+fmt(v,Math.abs(v)<1?2:1)+u;
    const amount=(v,k)=>v==null?'—':k==='KR'?(v>=1e12?fmt(v/1e12,2)+'조 원':fmt(v/1e8,1)+'억 원'):k==='coin'?fmt(v/1e6,1)+'백만 USDT':fmt(v/1e8,2)+'억 달러';
    const menu=(p,choices,initial,fn)=>{
      const bs=choices.map(([id,title])=>{const b=add(p,'button',title);b.type='button';b.setAttribute('aria-pressed',String(id===initial));b.onclick=()=>{bs.forEach(x=>x.setAttribute('aria-pressed',String(x===b)));fn(id)};return b});
    };
    const fold=(p,t)=>{const x=add(p,'details');add(x,'summary',t);return x};
    function draw(k) {
      root.replaceChildren();const x=data?.[k];
      if(!x){note(root,'이 시장은 아직 유효한 집계가 없습니다.');return}
      if(data.unavailable)note(root,'일부 원천 응답 지연 · 기존 이력 포함');
      if(x.cached || Date.now()-Date.parse(x.calculated)>36*36e5)note(root,'이전 집계 유지 · '+kst(x.calculated));
      if(k==='coin'){
        note(root,'바이낸스 현물 · USDT 거래쌍 '+x.count+'개 중 거래대금 상위 36개 검토 · 이력 충족 '+x.tested+'개');
        const box=add(root,'div',null,'fcards');
        x.rows.forEach((r,i)=>{
          const card=add(box,'div',null,'fcard');note(card,i?'거래 집중 '+i:'기준 코인');
          add(card,'strong',r.name+'  ·  '+fmt(r.ratio,2)+'배','fnum');
          note(card,'24시간 '+amount(r.amount,k)+' · 비중 '+fmt(r.share,2)+'%');
          note(card,['7일','30일','90일'].map((v,j)=>v+' '+num(r.change[j+1])).join('  /  '));
          note(card,'선물 '+amount(r.futures,k)+(r.futuresAt?' ('+new Date(r.futuresAt).toISOString().slice(11,16)+' UTC)':'')+' · 업비트 '+amount(r.upbit,'KR'));
        });
        note(root,kst(x.rows[0].at)+' 집계 · 배수는 최근 24시간 현물 거래대금과 직전 UTC 마감 20일 일평균 비교. 7·30·90일은 직전 같은 기간 대비. 선물과 업비트는 참고용이며 —는 자료 부족.');
        return;
      }
      const rows=x.rows,periods=[1,5,20,60,120,250];
      const bar=add(root,'div',null,'fbar');
      note(bar,x.date+' 마감 · '+rows.length+'개 테마 · '+x.count+'/'+x.expected+'종목 · 추정 거래대금 '+amount(x.total,k));
      const buttons=add(bar,'div',null,'ftabs'), body=add(root,'div');
      const render=i=>{
        body.replaceChildren();
        const valid=rows.filter(r=>r.shareDelta[i]!=null).sort((a,b)=>b.shareDelta[i]-a.shareDelta[i]);
        const lead=valid[0],w=periods[i]+'일';
        if(!lead){note(body,'이 기간은 비교 이력이 부족합니다.');return}
        const status=r=>r.change[i]>0?(r.other[i]<0?'선택적 쏠림':'동반 증가'):'비중만 상승';
        const rising=valid.filter(r=>r.shareDelta[i]>0);
        add(body,'div',w+' 평균 · 표본 전체 '+num(x.market[i])+'  /  '+lead.name+' '+num(lead.change[i])+'  /  나머지 '+num(lead.other[i])+'  ·  '+(rising.length?status(lead):'변화 없음'),'ftext');
        const cards=add(body,'div',null,'fcards');
        rising.slice(0,3).forEach((r,idx)=>{
          const card=add(cards,'div',null,'fcard');
          note(card,(idx+1)+'위  ·  '+status(r));
          add(card,'strong',r.name+'  '+num(r.shareDelta[i],'%p'),'fnum');
          note(card,'거래대금 '+num(r.change[i])+' · 나머지 '+num(r.other[i]));
          note(card,'최근일 대표 '+r.lead+' · 테마 '+amount(r.amount,k)+' · 비중 '+fmt(r.share,2)+'%');
          note(card,r.change[1]==null?'5일 비교 자료 부족':'최근 5일 증가 '+r.breadth+'/'+r.coverage[1]+'종목 · 직전 5일 평균 상회 '+r.days+'일');
        });
        note(body,'직전 '+w+' 대비 거래대금 점유율 상승 순서 · 표본 내 추정치이며 순매수액과 다릅니다.');
        const more=fold(body,'다시 늘어난 테마 · 거래 위축 TOP 5');more.open=window.innerWidth>730;const lists=add(more,'div',null,'flist');
        function list(title,items,idx){
          const box=add(lists,'div');add(box,'h3',title);
          if(!items.length)note(box,'해당 테마 없음');
          for(const r of items.slice(0,5)){
            const item=add(box,'div',null,'frow');add(item,'span',r.name+' · '+r.lead);
            add(item,'span',num(r.shareDelta[idx],'%p'),r.shareDelta[idx]>0?'fnum':'fdown');
          }
        }
        list('다시 늘어난 테마 · 5일',rows.filter(r=>r.change[1]>0&&r.shareDelta[1]>0&&r.shareDelta[3]!=null&&r.shareDelta[3]<0&&r.days>=3),1);
        list('거래대금·비중 동반 감소 · '+w,valid.filter(r=>r.change[i]<0&&r.shareDelta[i]<0).reverse(),i);
        if(x.scan?.names?.length){
          const sc=x.scan;note(body,'국내 테마 밖 거래 상위 · 네이버 '+fmt(sc.n,0)+'종목 확인');
          add(body,'div',sc.names.map(([n,v])=>n+' '+amount(v,k)).join('  ·  '),'ftext');
          if(sc.jumps.length)note(body,'거래 급증 · '+sc.jumps.map(([n,v])=>n+' '+v+'배').join(' · '));
        }
      };
      menu(buttons,periods.map((v,i)=>[i,v+'일']),1,render);render(1);
      const heat=fold(root,'전체 테마 · 단기와 중장기 비교');
      note(heat,'직전 같은 기간 대비 거래대금 변화율(%) · 청록 증가 / 분홍 감소 · — 비교 불가');
      const grid=add(heat,'div',null,'fheat');
      for(const h of ['테마',...periods.map(n=>n+'일')])add(grid,'div',h,'fcell');
      for(const r of rows){
        const cell=add(grid,'div',r.name,'fcell');add(cell,'small',r.state);
        r.change.forEach(v=>{
          const c=add(grid,'div',v==null?'—':(v>0?'+':'')+Math.round(v),'fcell');
          if(v!=null)c.style.background='rgba('+(v>=0?'31,183,151,':'213,75,102,')+Math.min(.74,.08+Math.abs(v)/115)+')';
        });
      }
      const members=fold(heat,'테마별 대표 종목');
      rows.forEach(r=>note(members,r.name+' · '+r.leaders.join(' / ')));
      const chart=fold(root,'거래대금 점유율 추이 · 최대 5년');
      note(chart,'최근일 거래대금 상위 5개 테마와 기타 · 최근 60거래일은 일별, 이전은 주별 · 상장·자료 유무에 따라 과거 표본 수가 달라집니다.');
      const range=add(chart,'div',null,'ftabs'),plotBox=add(chart,'div',null,'fplot');
      let months=12;
      function paint(){
        if(!chart.open)return;
        const from=new Date(x.date);from.setUTCMonth(from.getUTCMonth()-months);
        const points=x.chart.filter(p=>p[0]>=from.toISOString().slice(0,10));
        if(!window.Plotly||!points.length){plotBox.textContent='차트를 불러오지 못했습니다.';return}
        const traces=[...x.series,'기타'].map((name,j)=>({name,x:points.map(p=>p[0]),y:points.map(p=>j===5?Math.max(0,100-p.slice(1).reduce((a,b)=>a+b,0)):p[j+1]),type:'scatter',mode:'lines',stackgroup:'one',line:{width:1,color:['#38cbb1','#639ff9','#f8ba60','#ba90ff','#f47e91','#425975'][j]},hovertemplate:'%{y:.1f}%<extra>'+name+'</extra>'}));
        Plotly.react(plotBox,traces,{autosize:true,margin:{l:39,r:8,t:6,b:36},font:{color:'#acc3dd',size:10},paper_bgcolor:'transparent',plot_bgcolor:'transparent',showlegend:false,yaxis:{range:[0,100],ticksuffix:'%',fixedrange:true},xaxis:{type:'date',nticks:4,fixedrange:true},hovermode:'x unified'},{displayModeBar:false,responsive:true});
      }
      menu(range,[[1,'1개월'],[3,'3개월'],[6,'6개월'],[12,'1년'],[36,'3년'],[60,'5년']],12,n=>{months=n;paint()});
      const legend=add(chart,'div',null,'flegend');[...x.series,'기타'].forEach((name,i)=>add(legend,'span','● '+name).style.color=['#38cbb1','#639ff9','#f8ba60','#ba90ff','#f47e91','#9bb0c8'][i]);
      chart.ontoggle=paint;
      note(heat,'종가 × 거래량 추정 · '+(k==='US'?'Yahoo Finance':'네이버증권 · Yahoo Finance')+' · 다시 늘어난 테마는 60일 비중 하락 후 5일 거래대금과 비중이 함께 증가한 경우입니다.');
      if(x.missing.length)note(root,'최근일 누락 · '+x.missing.join(', '));
    }
    menu(tabs,[['US','미국'],['KR','한국'],['coin','코인']],'US',draw);draw('US');
  }
  load('./public_dashboard.json').then(d=>{snapshot=d;try{flowView(d.turnover)}catch(e){console.error(e);if($('flow-body'))$('flow-body').textContent='거래대금 자료 확인 필요'}checkpoints(d);signals(d.bottom);activityHistory(d.bottom.activity||{});market(d);cycles(d);}).catch(()=>{$('updated').textContent='공개용 자료를 불러오지 못했어. 새로고침 후 확인해.';});
  load('./news.json').then(d=>{const box=$('news-items');box.replaceChildren();$('news-time').textContent=Number(d.date.slice(5,7))+'월 '+Number(d.date.slice(8,10))+'일 이슈 정리';(d.items||[]).forEach((x,i)=>{const card=el('article',null,'checkpoint');card.append(el('strong',(i+1)+'. '+x.title));(x.sentences||[]).forEach(t=>card.append(el('p',t)));(x.sources||[]).forEach(s=>card.append(link(s.label,s.url)));box.append(card);});}).catch(()=>{});
  load('../fed-liquidity/data.json').then(d=>{const keys=[['WALCL','총자산'],['WTREGEN','TGA'],['RRPONTSYD','ON RRP'],['WRESBAL','지급준비금'],['net','순유동성']];plot('chart',keys.map(([key,name])=>({name,x:d.rows.map(r=>r.date),y:d.rows.map(r=>r[key]),mode:'lines'})),'조 달러');const render=all=>{$('liqrows').replaceChildren();(all?d.rows.slice().reverse():d.rows.slice(-3).reverse()).forEach(r=>{const tr=el('tr');tr.append(el('td',r.date));keys.forEach(([key])=>tr.append(el('td',fmt(r[key],3))));$('liqrows').append(tr);});};render(false);let all=false;$('toggle-liquidity').onclick=()=>{all=!all;render(all);$('toggle-liquidity').textContent=all?'최근 3주만 보기':'이전 주간 수치 펼치기';};$('liqdate').textContent='최근 주간 관측 '+(d.rows.at(-1)?.date||'—');}).catch(()=>{});
  $('showallsectors').onclick=()=>{allSectors=!allSectors;renderSectors();};
  document.querySelectorAll('[data-table-toggle]').forEach(b=>b.onclick=()=>{$(b.dataset.tableToggle).classList.toggle('show-details');});
})();


