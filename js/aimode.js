/**
 * AI 모드 (스테이지 선택 'AI 모드' 토글, main.js → hooks.aiMode → Battle.aiMode)
 *  이동만 바꿈: 공격·스킬 사용 판단은 기존 자동 그대로, 스킬의 강제 이동(돌진·순간이동 등 u.action)도 그대로.
 *  판단: W.period 초마다(전투 시간 기준) 후보 9개(제자리 + 8방향)를 W.hz 초 앞까지 가볍게 예측해 점수가 가장 높은 쪽으로 이동.
 *   점수 단위는 대략 '체력 %'. 맞을 것 같으면 −(예상 피해 %), 내가 때릴 수 있으면 +(상대 체력 대비 %).
 *   예측 대상(공통 구조): 상대 팀 투사체(b.proj: 위치·속도·반경, 유도/필중 = 제외), 상대가 건 예고 판정(b.tele: 원·선·부채꼴),
 *   상대 돌진(action dash/charge 의 목표점), 예고 없는 근접 스킬(시전 직후). 평타·몸통 박치기는 점수에서 뺌(W.dealK·basic·bump = 0).
 *  결정적: 난수 안 씀, 동점은 후보 순서(제자리 → 오른쪽부터 시계 방향)로 깸 → 리플레이 그대로 재현.
 *  꺼짐 / 탈출맵 / 연습 / 특수 규칙 스테이지(SKIP) / 직접 플레이의 내 팀(aiSkipTeam) / 소환수 / 직접 조작 유닛은 기존 이동 그대로.
 */
(() => {
  // ---------- 가중치 표 (여기만 고치면 됨) ----------
  const W = {
    period: 0.125, // 판단 주기(초) = 1초에 8번
    hz: 0.4,       // 앞을 보는 시간(초)
    steps: 4,      // 예측 단계 수 (hz / steps 초 간격)
    hitK: 1.0,     // 맞음: 예상 피해(내 최대 체력 %) × hitK 만큼 감점
    hitMin: 3,     // 맞음: 최소 감점 (피해가 아주 작아도)
    tele: 8,       // 상대 예고 판정 안에 있게 됨: 감점 (어느 스킬인지 모를 때만. 알면 그 스킬의 피해 % + 행동불능 감점)
    telePad: 8,    // 아는 스킬의 예고 판정: 실제 판정이 예고보다 이만큼 넓다고 봄(px)
    ccK: 6,        // 행동불능(기절·빙결 등) 1초당 감점 (피해와 별도)
    wallHit: 4,    // 넉백·벽꿍 스킬에 맞을 때 뒤가 벽이면: 추가 감점
    castWin: 0.6,  // 예고 없는 근접 스킬: 시전 후 이 시간(초) 동안 시전자 주변을 위험 지역으로 봄
    prep: 6,       // [1순위] 쓸 준비가 된 내 스킬이 맞기 좋은 자리: 최대 가점 (스킬 위력에 따라 0.5~2배)
    prepT: 1.0,    // [1순위] 쿨타임이 이 시간(초) 이하로 남으면 준비 이동 시작
    prepC: 0.5,    // [1순위] 스킬 거리 안에서 '가장 좋은 거리'에서 벗어난 만큼 깎는 비율
    prepWall: 3,   // [1순위] 돌진·넉백 스킬: 상대 뒤에 벽이 오는 각도: 가점
    tier: 1.0,     // [1순위] 1순위 점수가 최고점과 이만큼 이내인 후보들 중에서 나머지(2순위 회피 등) 점수로 고름
    dash: 10,      // 돌진하는 상대와 부딪힘(기술): 최소 감점
    dodge: 4,      // 제자리면 맞는데 이 이동은 피함: 추가 점수
    dealK: 0,      // 내 평타·몸 충돌이 들어감: 상대 최대 체력 % × dealK 가점 (t341u: 0 = 점수에서 뺌)
    early: 0.4,    // 늦게 들어가면 깎는 비율 (마지막 단계 = 1 − early). dealK 가 0이면 쓰이지 않음
    basic: 0,      // 상대 평타 감점 배수 (t341u: 0 = 점수에서 뺌, 다시 켜려면 1)
    bump: 0,       // 상대 몸통 박치기 감점 배수 (t341u: 0 = 점수에서 뺌, 다시 켜려면 1)
    skill: 3,      // 쓸 수 있는 스킬(거리 조건을 못 읽은 스킬만)이 있고 상대가 스킬 거리 안: 가점
    approach: 0,   // 근접 캐릭터: 상대에게 다가간 만큼 (최고 속도로 hz 초 = 1). 경로 거리 기준. t343u: 0 = 점수에서 뺌, 다시 켜려면 4
    band: 4,       // 원거리 캐릭터: 사격 자리(사선이 트이고 알맞은 거리)에 가까울수록 가점. 사선이 막히면 트이는 쪽으로 경로 거리 접근
    move: 0.15,    // 움직이는 후보 기본 가점 (위협·이득이 다 같을 때 가만히 있지 않게)
    keep: 0.15,    // 직전에 가던 방향 유지 가점 (동점일 때 한쪽으로 꾸준히 감)
    cell: 20,      // 길찾기 격자 한 칸(px)
    gridT: 0.5,    // 장애물 격자 갱신 주기(초) — 움직이는 벽·변하는 맵 대응
    wall: 4,       // 벽·건물에 막혀 거의 못 움직임: 감점
    corner: 3,     // 끝 위치가 구석(두 벽 모두 가까움): 감점
    edge: 0.5,     // 끝 위치가 벽 가까이: 감점
    margin: 34,    // 구석·벽 가까움 기준 거리(px)
    // ---- 기술별 사용 기준 (t346u, 사용자 기준) — 시전 미루기(gate)·준비 이동(1순위) ----
    gateMax: 2.5,  // 기준 점수가 낮아 미룰 때 최대 미루는 시간(초). 넘으면 그냥 씀
    gateMaxR: 4,   // 회피·방어기(상대 공격에 반응하는 기술)의 최대 미루는 시간(초)
    gateGap: 0.5,  // 미루기가 이 시간(초) 넘게 끊기면 미룬 시간을 처음부터 다시 셈
    evadeMin: 4,   // 회피기: 지금 자리에 머물면 받을 기술·평타 피해(내 최대 체력 %, 행동불능 포함)가 이 이상일 때 씀. t347u: 8→4 (평타 앞에서도 구르기·몽키 점프가 나오게)
    gimmick: 5,  // 기믹 스테이지 위험 최대 감점 (무조건 피하지는 않음, 기술 준비 가점과 비슷한 크기)
    follow: 8,   // [후속] 기술 명중 뒤 추가 동작(벽에 꽂기·연계 추격 등) 최대 가점. 명중 상태가 이어지는 동안 1순위보다 우선, 기술 위험 필터는 유지
    followTier: 0.5, // [후속] 후속 점수가 최고점과 이만큼 이내인 후보만 남김 (벽 감점에 밀리지 않게 좁힘)
    blockMin: 4,   // 방어기(방벽·튕겨내기·가볍게 휘두르기): 막을 투사체·기술 피해 합이 이 이상일 때 씀
    scarlet: 0.4,  // 비색 파문추: 받는 피해 감소분(×0.6 → 0.4)과
    scarletCost: 6,//   체력 소비(6%)를 비교 — 다가오는 피해 × scarlet ≥ cost 일 때 씀
    safeD: 120,    // 안전 사용(장전·탄피 수집·정말 미워!): 위협 0 + 상대가 이 거리 이상
    farD: 160,     // 기도: 상대가 이 거리 이상
    openMin: 6,    // 기도: 8방향 중 50px 움직일 수 있는 방향 수 이 이상
    nearD: 160,    // 추적(아오오니): 이 거리 이하에서 씀
    combD: 165,    // 머리 손질: 쓸 수 있는 거리(150 초과) 중 가까울수록 — 이 거리를 목표로 이동
    standD: 220,   // 스탠드 전개: 상대가 이 거리 이하
    absorbD: 200,  // 흡수: 상대가 이 거리 이하(복사한 기술을 바로 쓸 수 있게)
    wallNear: 80,  // 최후의 변신·다른 방의 문: 상대가 외벽에서 이 거리 이하(구석이면 두 벽)
    pathR: 60,     // 설치형(냉장고·지뢰): 설치 지점이 상대 진행 경로(앞 1초)에서 이 거리 이하
    ufoMin: 0.5,   // 우주선: 상대 기술 중 쿨타임 중인 비율이 이 이상(쿨 증가가 실제로 늘어남)
    preT: 0.4,     // 기화 냉동법: 상대 평타 쿨이 이 시간(초) 이하이거나 기술 동작 중
    ruleW: 1,      // 기술별 준비 이동 점수 배수 (× prep)
    turn: 0,       // 직전 방향과 다름: 감점 (제자리로 바꾸는 건 0)
    reverse: 0,    // 직전 방향과 반대 쪽(100°↑): 추가 감점
    osc: 0,        // 최근 1초 동안 반대로 꺾은 횟수 × osc: 추가 감점 (왔다 갔다 방지)
    // ---- 대치 이동 (t349u, 벨트스크롤 적처럼 맞추기 어렵게) ----
    stance: 2.2,     // 대치 중 횡·대각 이동 최대 가점 (원거리 사격 자리 점수 band(4)보다 작아 사격 위치를 해치지 않음)
    stanceHold: 0.5, // 대치 중 같은 방향을 최소 이 시간(초) 유지 (떨림 방지)
    stanceLine: 1.8, // 상대 조준선(상대→나) 위에 오래 머물면 감점
    stanceEdge: 1.0, // 사거리 경계 근처에서 들어갔다 빠지는 가점
    stanceR: 100,    // 대치 판정: 교전 사거리(양쪽 사거리·리치)에서 이만큼 이내일 때만
    // ---- 당구장 (t390u, js/billiard.js aiSteer) ----
    bilNear: 24,     // 상대가 이 거리(px) 안이면 샷 대신 전투·회피 (줄 맞춘 뒤 들어가는 중이면 그대로 침) — t391u: 70 → 24 (샷 우선)
    bilSafe: 20,     // 지금 자리에서 받을 기술 피해(내 체력 %)가 이보다 크면 샷 대신 피함 — t391u: 0 → 20 (아주 위험한 공격만 피함)
    bilTol: 2,       // 칠 자리에 이만큼(px) 가까워야 흰 공으로 들어감 (작을수록 정확, 오래 걸림)
    bilWalk: 1,      // 칠 자리까지 걷는 거리 감점 배수 (클수록 가까운 샷을 고름)
    bilMin: -10,     // 샷 점수(넣을 가망 − 컷 각도·거리·스크래치·8번 위험)가 이보다 낮으면 치지 않고 전투 — t391u: 0 → -10 (내 공을 먼저 맞히는 쿠션 샷 -8 도 침)
    // ---- 축구장 (t392u, js/stages5.js SOCCER.aiSteer) ----
    socDef: 120,     // 공이 내 골라인에서 이 거리(px) 안이면 수비 (골문으로 굴러와도 수비)
    socAtk: 130,     // 공이 상대 골라인에서 이 거리(px) 안이면 공격 (공 뒤로 돌아 골문 쪽으로 참)
    socSafe: 25,     // 수비·공격 중에도 지금 자리에서 받을 기술 피해(내 체력 %)가 이보다 크면 피함
    socNear: 22,     // 수비·공격 중 상대가 이 거리(px) 안으로 붙으면 전투 (공 몰기는 두 배)
    socTol: 3,       // 칠 자리 줄에서 옆으로 이만큼(px) 안이어야 공 중심으로 들어감 (작을수록 정확)
    // ---- 농구장 (t393u, js/stages7.js BB.aiSteer) ----
    bbHold1: 0,      // 1점 포인트: 슛 때 공 보유 시간(초) 목표 — 바로 가서 쏨
    bbHold2: 2.5,    // 2점 포인트·덩크: 보유 시간 목표 (성공률 +0.06/초)
    bbHold3: 5,      // 3점 포인트: 보유 시간 목표 (드리블 보너스 상한 0.3 = 5초, 포인트 수명 안에서)
    bbRisk: 0.8,     // 기대 점수에서 뺏길 위험(0~1) 감점 배수
    bbTime: 0.05,    // 기대 점수에서 걸리는 시간(초)당 감점
    bbPanic: 30,     // 상대가 (상대 공격 거리 + 이 값) 안으로 붙으면 버티지 않고 바로 슛 지점으로
    bbAvoid: 26,     // 공 들고 이동할 때 상대(공격 거리 + 이 값)를 피해 돌아감
    bbKite: 70,      // 버틸 때 목표 지점에서 이 거리 안에서 돎
    bbSteal: 55,     // 공 없는 쪽: 공 가진 상대가 이 거리 안이면 막기 대신 붙어서 뺏기
    bbPress3: 2,     // 상대가 3점 포인트를 두고 공을 이 시간(초) 넘게 들면 뺏기 거리 두 배
    bbSafe: 25,      // 지금 자리에서 받을 기술 피해(내 체력 %)가 이보다 크면 피함 (공 들고 슛 지점 코앞이면 그대로)
    bbSlow: 0.8,     // t394u: AI 모드에서 공을 든 유닛 이동 속도 배수
    bbPush: 45,      // t395u: AI 모드 뺏기 성공 때 뺏긴 쪽을 보던 방향 반대로 밀어내는 거리(px)
    bbHoop: 70,      // t394u: 공 들고 버틸 때 골대에서 이 거리(px) 안은 피함 (덩크 금지)
    // ---- 팽이 경기장 (t398u, js/stages6.js BEY.aiSteer) ----
    beyHit: 24,      // 돌진 노리기: 바퀴 끝난 뒤 돌진이 상대 예상 위치와 이 거리(px) 안으로 지나갈 때만 벽으로 감 (작을수록 확실할 때만)
    beyTime: 6,      // 노리기 점수에서 걸리는 시간(초)당 감점 (여러 방향 중 빨리 끝나는 쪽)
    beyWall: 14,     // 노리지 않을 때 벽에서 이 거리(px) 안으로 가는 방향이면 안쪽으로 꺾음
    beySafe: 30,     // 지금 자리에서 받을 기술 피해(내 체력 %)가 이보다 크면 팽이 동작 대신 기존 회피
    beyDodgeT: 0.15, // 상대 바퀴가 끝나기 이만큼(초) 전부터 돌진선과 수직으로 비킴 (더 일찍 움직이면 돌진 목표가 따라옴)
    beyDodgeW: 60,   // 돌진선에서 이 거리(px) 안이면 비킴
    beyFar: 1,       // 1 = 상대가 바퀴를 도는 동안 바퀴가 끝나는 자리에서 멀어짐 (돌진 거리가 길수록 비킬 시간이 늚), 0 = 안 함
    beyWallDodge: 70, // 상대 바퀴가 끝날 무렵 벽까지 이 거리(px) 안이면 벽에 닿아 내 바퀴를 돌며 비킴 (바퀴 중엔 돌진 목표 자리에 없음), 0 = 안 함
    beyCut: 0.25,    // 바퀴 끊기: 상대 바퀴마다 이 확률로 가로막기를 시도 (0 = 안 함, 약하게 시작)
    beyCutR: 130,    // 바퀴 끊기: 상대가 이 거리(px) 안일 때만
    beyCutGap: 2.5,  // 바퀴 끊기를 한 뒤 다시 하기까지(초) (붙어서 비비기 방지)
    // ---- 팽이 경기장 t400u ----
    beySlope: 15,    // 경기장 경사: 가운데 쪽으로 당기는 정도(px/s², 당기는 속도 = 절반 px/s, 0 = 없음). 클수록 반사가 가운데로 더 휨
    beySpiral: 0.15, // 나선 돌기: 기존 전투로 넘길 때 0.5초마다 돌기 시작할 확률 (0 = 안 함)
    beySpiralTime: 2.4, // 나선 돌기 한 번의 길이(초). 이 동안 반지름이 처음 값에서 beySpiralEnd 까지 줄어듦
    beySpiralEnd: 34, // 나선 돌기가 끝나는 반지름(px)
    beySpiralGap: 1.6, // 나선 돌기가 끝난 뒤 다시 시작하기까지(초)
    // ---- 팽이 경기장 t401u ----
    beyKb: 0.11,     // 부딪힐 때 튕기는 거리 = 기본 + 접근 속도(px/s) × 이 값 (클수록 크게 튕김, 0 = 안 함)
    beyKbBase: 8,    // 살짝 닿아도 밀리는 기본 거리(px)
    beyKbMax: 95,    // 한 번 튕기는 최대 거리(px)
    beyKbAtt: 0.55,  // 먼저 달려든 쪽(법선 쪽 속력이 더 큰 쪽)이 받는 튕김 비율
    beyKbRush: 1.25, // 둘 중 하나가 돌진 중이면 접근 속도에 곱하는 값
    bilRoll: 250,    // 흰 공이 이 속도(px/s)보다 빠르면 샷 준비를 멈추고 전투 (느려지면 미리 칠 자리로 감, 들어가는 건 거의 멈춘 뒤)
    bilGo: 1.6,      // t391u: 흰 공이 느려질 때까지 남은 시간(초)이 칠 자리까지 걷는 시간 + 이 값보다 짧으면 싸우지 않고 칠 자리로 (남는 시간에는 전투)
  };
  // 특수 규칙 스테이지: 이동이 경기 규칙 자체라 AI 모드를 적용하지 않음
  const SKIP = new Set(['baseball', 'dodge', 'race', 'snake']); // t390u: 당구장은 전용 당구 AI(js/billiard.js aiSteer), t392u: 축구장은 전용 축구 AI(js/stages5.js SOCCER.aiSteer), t393u: 농구장은 전용 농구 AI(js/stages7.js BB.aiSteer), t398u: 팽이 경기장은 전용 팽이 AI(js/stages6.js BEY.aiSteer)로 지원
  const MELEE = 80, TAU = Math.PI * 2;

  // ---------- 진화 연구소 유전자 (t355u, t371u 14항목): 포인트 → W 배율 ----------
  //  mul: 적용값 = 기본 W × (포인트 ÷ 기본 포인트).  inv: 회피기·방어기 '기준' — 포인트가 많을수록 기준이 낮아져 더 잘 씀 (0포인트 = 안 씀).
  //  add: 기본 W 가 0인 값 — 포인트 1당 +per.   모든 항목이 기본 포인트면 아무것도 덮어쓰지 않음 → AI 모드와 결과가 같음.
  const W0 = Object.assign({}, W);
  const GENE_ITEMS = [
    { id: 'evade',    name: '회피',           desc: '상대 기술을 피하는 정도',               def: 8, mode: 'mul', keys: ['hitK', 'hitMin', 'tele', 'telePad', 'ccK', 'wallHit', 'dash', 'dodge', 'castWin'] },
    { id: 'prep',     name: '기술 자리잡기',   desc: '내 기술이 잘 맞는 자리를 잡는 정도',     def: 6, mode: 'mul', keys: ['prep', 'prepWall', 'skill', 'ruleW'] },
    { id: 'stance',   name: '비켜서기',       desc: '대치 중 조준선에서 빗겨 서는 정도',       def: 5, mode: 'mul', keys: ['stance', 'stanceLine', 'stanceEdge'] },
    { id: 'gimmick',  name: '기믹 조심',      desc: '물·열차·해치 같은 맵 기믹을 조심',        def: 3, mode: 'mul', keys: ['gimmick'] },
    { id: 'wall',     name: '벽 피하기',      desc: '벽·구석에 몰리지 않기',                  def: 4, mode: 'mul', keys: ['wall', 'corner', 'edge'] },
    { id: 'follow',   name: '후속 동작',      desc: '기술 명중 뒤 벽 꽂기·연계 추격',          def: 4, mode: 'mul', keys: ['follow'] },
    { id: 'gate',     name: '회피기·방어기',   desc: '구르기·방벽 등을 쓰는 기준 (높을수록 자주)', def: 4, mode: 'inv', keys: ['evadeMin', 'blockMin'], mul: ['scarlet'] },
    { id: 'band',     name: '사격 자리',      desc: '원거리 캐릭터의 쏘기 좋은 거리 유지',      def: 4, mode: 'mul', keys: ['band'] },
    { id: 'move',     name: '움직임',         desc: '가만히 있지 않고 방향을 유지',            def: 2, mode: 'mul', keys: ['move', 'keep'] },
    { id: 'approach', name: '다가가기',       desc: '근접 캐릭터가 상대에게 다가가는 정도',     def: 0, mode: 'add', keys: ['approach'], per: 1 },
    // t371u 추가 (실험에서 효과가 컸던 값, 맨 뒤에 붙임 → 옛 유전자는 기본값으로 채워짐). lo = 0포인트일 때도 이만큼은 남김(0으로 나누기 방지)
    { id: 'deal',     name: '평타 노리기',     desc: '근접 캐릭터가 평타·몸통 박치기가 닿는 자리로 가는 정도', def: 0, mode: 'add', keys: ['dealK'], per: 0.2, v: 2 },
    { id: 'stanceR',  name: '대치 거리',       desc: '옆걸음 대치를 시작하는 거리 (높을수록 멀리서부터)',   def: 4, mode: 'mul', keys: ['stanceR'], v: 2 },
    { id: 'hold',     name: '대치 방향 유지',   desc: '대치 중 한 방향으로 움직이는 시간 (높을수록 길게)',   def: 4, mode: 'mul', keys: ['stanceHold'], lo: 0.5, v: 2 },
    { id: 'margin',   name: '벽 거리',         desc: '벽·구석으로 여기는 거리 (높을수록 벽에서 멀리)',      def: 4, mode: 'mul', keys: ['margin'], v: 2 },
  ];
  const GENE = { TOTAL: 52, MIN: 0, MAX: 12, ITEMS: GENE_ITEMS }; // t371u: 40 → 52 (새 항목 기본 포인트 0+4+4+4)
  GENE.defaults = () => { const p = {}; for (const it of GENE_ITEMS) p[it.id] = it.def; return p; };
  GENE.isDefault = p => !p || GENE_ITEMS.every(it => (p[it.id] == null ? it.def : p[it.id]) === it.def);
  // 값 검사·보정: 모르는 항목은 버리고, 없는 항목은 기본 포인트, 범위·정수로 맞춘 뒤 총합이 TOTAL(52)이 되게 조정(항목 순서대로 깎거나 채움). strict 면 보정 대신 null.
  GENE.normalize = (p, strict) => {
    const o = {}; let sum = 0;
    for (const it of GENE_ITEMS) { let v = p && p[it.id] != null ? p[it.id] : it.def; if (!Number.isInteger(v) || v < GENE.MIN || v > GENE.MAX) { if (strict) return null; v = Math.max(GENE.MIN, Math.min(GENE.MAX, Math.round(+v) || 0)); } o[it.id] = v; sum += v; }
    if (sum !== GENE.TOTAL) { if (strict) return null; for (let i = GENE_ITEMS.length - 1; sum > GENE.TOTAL && i >= 0; i = i ? i - 1 : GENE_ITEMS.length - 1) { const id = GENE_ITEMS[i].id; if (o[id] > GENE.MIN) { o[id]--; sum--; } }
      for (let i = 0; sum < GENE.TOTAL; i = (i + 1) % GENE_ITEMS.length) { const id = GENE_ITEMS[i].id; if (o[id] < GENE.MAX) { o[id]++; sum++; } } }
    return o;
  };
  // 포인트 → W 덮어쓰기 값 ({키: 값}). 기본 포인트인 항목은 건드리지 않음.
  GENE.overrides = p => {
    const ov = {}; if (!p) return ov;
    for (const it of GENE_ITEMS) { const v = p[it.id]; if (v == null || v === it.def) continue;
      if (it.mode === 'add') for (const k of it.keys) ov[k] = W0[k] + (v - it.def) * (it.per || 1);
      else if (it.mode === 'inv') { for (const k of it.keys) ov[k] = v <= 0 ? 1e9 : W0[k] * it.def / v; for (const k of it.mul || []) ov[k] = W0[k] * v / it.def; }
      else for (const k of it.keys) ov[k] = W0[k] * Math.max(v, it.lo || 0) / it.def; }
    return ov;
  };
  // 이 유닛의 유전자(있으면)로 W 를 잠깐 바꿔 fn 실행. 기본이면 그대로 실행. 같은 스레드에서 차례로만 불리므로 안전.
  function withGene(b, u, fn) {
    const g = b.hooks && b.hooks.aiGenes && b.hooks.aiGenes[u.team], p = g && (g.p || g); if (!p || GENE.isDefault(p)) return fn();
    let ov = g._ov; if (!ov) { ov = GENE.overrides(p); Object.defineProperty(g, '_ov', { value: ov, enumerable: false }); } const keys = Object.keys(ov); // 캐시는 저장·리플레이에 안 들어가게 숨김 속성
    for (const k of keys) W[k] = ov[k];
    try { return fn(); } finally { for (const k of keys) W[k] = W0[k]; }
  }
  const DIRS = [null]; for (let i = 0; i < 8; i++) DIRS.push(i * TAU / 8); // 0 = 제자리, 1~8 = 오른쪽부터 시계 방향(화면 y 아래)

  function active(b, u) {
    if (!b.aiMode || b.escape || b.noCombat || b.over || b.freeze) return false;
    if (u.summon || u.manual || u.team === b.aiSkipTeam || u.dgProxy) return false;
    if (SKIP.has(b.stageId) || (b.dg && b.dg.on)) return false;
    return true;
  }
  const pct = (dmg, tgt) => Math.max(0, dmg) / Math.max(1, tgt.maxHp) * 100;
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)); return Math.hypot(px - ax - dx * t, py - ay - dy * t); };
  const angDiff = (a, c) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c)));
  // 대치 패턴 시드: 전투 시간과 팀·캐릭터 id 만 사용 (그리는 난수 금지, 위치가 바뀌어도 유지 시간 안이 흔들리지 않음)
  function stanceSeed(b, u) {
    const slot = Math.floor(b.time / W.stanceHold);
    let h = ((slot + 1) * 0x9E3779B9) ^ ((u.team + 3) * 0x85EBCA6B);
    const id = (u.def && u.def.id) || '';
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0xA24BAED5);
    return (h ^ (h >>> 16)) >>> 0;
  }
  function inStance(b, u, e, ctx, stayHurt, hasF) {
    if (hasF || (ctx.prep && ctx.prep.length) || (ctx.rule && ctx.rule.length)) return false;
    if (stayHurt > 1e-9) return false;
    if (!e || e.dead) return false;
    const d = Math.hypot(u.x - e.x, u.y - e.y);
    const reach = Math.max(u.st.range || 0, e.st.range || 0, u.reach || 0, e.reach || 0, 80);
    return d <= reach + W.stanceR;
  }
  // 대치 점수: 조준선에서 빗겨 서는 횡·대각, 사거리 경계의 드나듦. 반환은 가점(양수·음수) 합
  function stanceScore(b, u, e, x, y, th, A, ideal) {
    const dx = u.x - e.x, dy = u.y - e.y, d0 = Math.hypot(dx, dy) || 1;
    const ax = dx / d0, ay = dy / d0; // 조준선: 상대 → 나 (상대 평타·투사체가 날아오는 축)
    const mx = th == null ? 0 : Math.cos(th), my = th == null ? 0 : Math.sin(th);
    const along = mx * ax + my * ay, perp = mx * -ay + my * ax;
    const side = A.stSide || 1, phase = A.stPhase || 0, want = phase === 2 ? -side : side;
    let s = 0;
    if (th == null) s -= 0.35 * W.stance; // 가만히 있으면 맞추기 쉬움
    else {
      const p = perp * want, absP = Math.abs(perp), absA = Math.abs(along);
      if (absP >= 0.45) s += W.stance * (0.7 + 0.3 * Math.max(0, p)); // 횡이동·대각선
      if (absA > 0.85 && absP < 0.4) s -= W.stance * 0.5; // 조준선 위를 그대로 오감
    }
    const off = Math.abs((x - e.x) * -ay + (y - e.y) * ax);
    s += 0.2 * W.stance * Math.min(1, off / 36); // 조준선에서 빗겨 선 만큼
    if ((e.st.range || 0) < MELEE && Math.abs(y - e.y) > 18 && th != null && Math.abs(my) > 0.4) s += 0.15 * W.stance; // 근접 상대 정면(가로 축)에서 벗어남
    const bear0 = Math.atan2(dy, dx), bear1 = Math.atan2(y - e.y, x - e.x);
    if ((A.bearT || 0) > 0.35 && angDiff(bear1, bear0) < 0.2) s -= W.stanceLine; // 같은 직선에 오래
    const ranged = u.st.range >= MELEE;
    const ring = ranged ? ideal : Math.max((e.reach || 50) + 16, 64);
    const amp = ranged ? 18 : 26;
    const wantD = phase === 1 ? ring + amp : phase === 3 ? ring - amp : ring;
    const d1 = Math.hypot(x - e.x, y - e.y);
    s += W.stanceEdge * (1 - Math.min(1, Math.abs(d1 - wantD) / 40));
    if (ranged && Math.abs(d1 - ideal) > 50) s -= W.stance * 0.6 * Math.min(1, (Math.abs(d1 - ideal) - 50) / 60); // 사격 자리를 너무 벗어나지 않음
    return s;
  }


  // 상대 위치 예측: 돌진 중이면 목표점으로, 아니면 지금 방향·속도로 직선 (경기장 안으로)
  function foePath(b, e, N, dt) {
    const out = [], A = e.action, dashing = A && (A.type === 'dash' || A.type === 'charge') && A.tx != null && A.dur > 0;
    for (let k = 1; k <= N; k++) { const t = k * dt; let x = e.x, y = e.y;
      if (dashing) { const q = Math.min(1, (A.t + t) / A.dur); x = A.sx + (A.tx - A.sx) * q; y = A.sy + (A.ty - A.sy) * q; }
      else if (e.moving && !A && !e.blocked('blocksMove')) { x += Math.cos(e.dir) * e.speed * t; y += Math.sin(e.dir) * e.speed * t; const p = b.clampPos(x, y, e.pad, e); x = p.x; y = p.y; }
      out.push({ x, y, dash: dashing }); }
    return out;
  }
  function inTele(T, x, y, pad) {
    if (T.type === 'circle') return Math.hypot(x - T.x, y - T.y) < T.r + pad;
    if (T.type === 'line') return segDist(x, y, T.x1, T.y1, T.x2, T.y2) < (T.w || 10) / 2 + pad;
    if (T.type === 'fan') { const d = Math.hypot(x - T.x, y - T.y); return d < T.len + pad && angDiff(Math.atan2(y - T.y, x - T.x), T.a) <= T.spread / 2 + 0.05; }
    return false;
  }



  // ---------- 스킬 지식 표: 캐릭터 코드에서 자동 추출 + 수동 보정 ----------
  //  lo/hi: 사용 거리(canUse 의 d > N / d < N), dmg: 공격력 배수(slot.mult 또는 use 안 'atk * N' 최댓값), hits, cc: 행동불능 초,
  //  selfR: 자기 중심 원 범위, fan: {len, spread}, line: 선 예고, dash: 돌진, wall: 넉백·벽꿍, sure: 필중(회피 계산 제외), zone: 예고 없는 근접기
  const MAN = { // 수동 보정 (코드를 읽고 확인한 값)
    dashSlash: { sure: true },                 // b.chase: 상대를 따라감
    shadowStrike: { sure: true, zone: false }, // 상대 등 뒤로 순간이동
    holyLight: { sure: true, dmg: 1.0 },       // 상대 위치에 번개
    fireball: { r: 58 },                       // 예고 r 58, 판정 r+8
    groundSlam: { selfR: 92 },                 // 예고 85, 판정 92
    lanceCharge: { dash: true },
    arrowVolley: { fan: { len: 210, spread: 0.6 }, dmg: 0.85, hits: 5 },
    garroteBurst: { sure: true },
    dtQuick: { dmg: 0.67, hits: 3, dash: true, wall: true, hi: 170, zone: false }, // 달타냥 쾌검: 찌르며 나아가는 3연타 + 마지막 벽 밀치기 (use 안 곱이 C.mult 라 수동)
    dtShot: { dmg: 0.68, hits: 5, fan: { len: 200, spread: 0.44 }, hi: 150, zone: false },     // 가이드 샷: 부채꼴 예고, 5연사 (가까울수록 아픔)
    dtPierce: { dmg: 1.25, hi: 100 },
  };
  const CC_ST = new Set(); try { for (const k in STATUS_DEFS) { const d = STATUS_DEFS[k]; if (d && (d.blocksAct || d.blocksMove)) CC_ST.add(k); } } catch (_) {}
  const KBC = new WeakMap(), SK = () => (typeof SKILLS !== 'undefined' ? SKILLS : {});
  function kb(slot) {
    let K = KBC.get(slot); if (K) return K;
    const sk = SK()[slot.id] || {}, cu = String(slot.canUse || sk.canUse || ''), src = String(sk.use || '');
    const lo = [...cu.matchAll(/\bd\s*>=?\s*(\d+)/g)].map(m => +m[1]), hi = [...cu.matchAll(/\bd\s*<=?\s*(\d+)/g)].map(m => +m[1]);
    const dm = [...src.matchAll(/atk\s*\*\s*\(?\s*(?:[A-Za-z.]+\s*\|\|\s*)?([\d.]+)/g)].map(m => +m[1]);
    let cc = (slot.stun || 0) + (slot.wallStun || 0) * 0.5;
    for (const a of slot.applies || []) if (CC_ST.has(a.status)) cc += (a.duration || 1) * (a.chance == null ? 1 : a.chance);
    const sm = src.match(/telegraphCircle\(\s*u\.x\s*,\s*u\.y\s*,\s*(\d+)/), fm = src.match(/telegraphFan\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*,\s*(\d+)/);
    const anyTele = /telegraph(Circle|Line|Fan)/.test(src);
    K = { id: slot.id, lo: lo.length ? Math.max(...lo) : 0, hi: hi.length ? Math.min(...hi) : null, dmg: slot.mult || (dm.length ? Math.max(...dm) : 0), hits: slot.hits || 1, cc,
      selfR: sm ? +sm[1] + 7 : (slot.r || slot.R || slot.kr) && !anyTele && /u\.x/.test(src) ? (slot.r || slot.R || slot.kr) : 0,
      fan: fm ? { spread: +fm[1], len: +fm[2] } : null, line: /telegraphLine/.test(src), dash: /b\.(dash|chase)\(/.test(src),
      wall: !!(slot.wallMult || slot.wallStun || slot.push || slot.kr || /knock|push\(/.test(src)), sure: /b\.chase\(/.test(src) && !anyTele, tele: anyTele };
    Object.assign(K, MAN[slot.id] || {});
    K.zone = K.zone ?? (!K.tele && !K.sure && K.hi != null && K.hi <= 130 && K.dmg > 0 && !/shoot\(/.test(src));
    K.known = K.hi != null || K.tele || K.dmg > 0; KBC.set(slot, K); return K;
  }
  // 아는 스킬에 맞을 때 감점 = 피해(내 최대 체력 %) + 행동불능 초 × ccK
  const kHurt = (K, f, u) => Math.max(W.hitMin, pct(K.dmg * f.st.atk * K.hits, u) * W.hitK) + K.cc * W.ccK;
  // (x,y) 뒤(시전자 반대쪽)가 가까이 벽인가
  const wallBehind = (b, u, x, y, ox, oy, L) => { const d = Math.hypot(x - ox, y - oy) || 1, bx = x + (x - ox) / d * L, by = y + (y - oy) / d * L, q = b.clampPos(bx, by, u.pad, u); return Math.hypot(q.x - bx, q.y - by) > 4 || !!b.blockAt(bx, by - 4, 6); };


  // ---------- 기술별 사용 기준 (t346u): gate = 시전 미루기 판단, move = 쿨 prepT 이하일 때 1순위 준비 이동 ----
  //  T = 지금 자리에 머물면 받을 기술 피해(시전된 예고·투사체·돌진·근접기, 평타 제외 원시값 포함), P = 다가오는 투사체 피해 합
  const corner = (b, x, y, m) => { const P = b.play || AR; return ((x - P.x < m || P.x + P.w - x < m) ? 1 : 0) + ((y - P.y < m || P.y + P.h - y < m) ? 1 : 0); };
  const openDirs = (b, u, x, y) => { let n = 0; for (let i = 0; i < 8; i++) { const a = i * TAU / 8, tx = x + Math.cos(a) * 50, ty = y + Math.sin(a) * 50, q = b.clampPos(tx, ty, u.pad, u); if (Math.hypot(q.x - tx, q.y - ty) < 4 && !b.blockAt(tx, ty - 4, 8 + u.pad)) n++; } return n; };
  const fwd = (e, t) => ({ x: e.x + (e.moving ? Math.cos(e.dir) * e.speed * t : 0), y: e.y + (e.moving ? Math.sin(e.dir) * e.speed * t : 0) });
  const pathDist = (e, x, y) => { const f = fwd(e, 1.0); return segDist(x, y, e.x, e.y, f.x, f.y); };
  const atkReady = (u, skip) => u.skills.some((s, i) => s.id !== skip && !s.hidden && u.skillT[i] <= W.prepT && kb(s).dmg > 0 && !RULES[s.id]);
  const RULES = {
    pray:        { r: 0, gate: (c) => c.d >= W.farD && openDirs(c.b, c.u, c.u.x, c.u.y) >= W.openMin,
                   move: (c, x, y, dE) => 0.6 * Math.max(-1, Math.min(1, (dE - 110) / 150)) + 0.4 * (openDirs(c.b, c.u, x, y) / 8) },
    barrier:     { r: 1, gate: (c) => c.P >= W.blockMin },
    bindingSeal: { r: 1, gate: (c) => c.T + c.B >= W.evadeMin },
    absorb:      { r: 0, gate: (c) => c.d <= W.absorbD && c.e.skills.some(s => !s.hidden && kb(s).dmg > 0) },
    schFinal:    { r: 0, gate: (c) => corner(c.b, c.e.x, c.e.y, W.wallNear) >= 1,
                   move: (c, x, y, dE, ep) => { const P = c.b.play || AR, cx = ep.x < P.x + P.w / 2 ? P.x : P.x + P.w, cy = ep.y < P.y + P.h / 2 ? P.y : P.y + P.h, ax = cx - ep.x, ay = cy - ep.y, bx = ep.x - x, by = ep.y - y, L = (Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1;
                     return 0.6 * ((ax * bx + ay * by) / L) + 0.4 * (1 - Math.min(1, Math.max(0, dE - 100) / 160)); } }, // 상대를 가까운 구석 쪽으로 미는 각도 + 가까이
    lmStand:     { r: 0, gate: (c) => !!(c.u.lmStand && !c.u.lmStand.dead && c.u.lmStand.summon && !c.u.lmStand.summon.ended) || c.d <= W.standD }, // 호출(이미 전개)은 그대로
    mcReload:    { r: 0, gate: (c) => c.T === 0 && c.P === 0 && c.d >= W.safeD },
    gjDeflect:   { r: 1, gate: (c) => c.P + c.T >= W.blockMin },
    gjClimb:     { r: 0, gate: (c) => c.T + c.B >= W.evadeMin || atkReady(c.u, 'gjClimb') },
    arRoll:      { r: 1, gate: (c) => c.T + c.B >= W.evadeMin },
    arWhistle:   { r: 0, gate: (c) => { const e = c.e, C = e.aiCast; return !!e.action && (!!(e.action.tx != null) || (!!C && c.b.time - C.t < 1 && kHurt(kb(C.slot), e, c.u) >= W.evadeMin)); } },
    arCollect:   { r: 0, gate: (c) => c.T === 0 && c.P === 0 && c.d >= W.safeD },
    okSwat:      { r: 1, gate: (c) => c.P >= W.blockMin },
    jsFix:       { r: 0, gate: (c) => atkReady(c.u, 'jsFix') || c.e.blocked('blocksMove') },
    jsRestore:   { r: 0, gate: (c) => c.u.hp < c.u.maxHp * 0.35 ? (c.T > 0 || c.d < 110) : (c.T === 0 && c.P === 0) },
    jsComb:      { r: 0, gate: (c) => c.d <= W.combD + 30, move: (c, x, y, dE) => 1 - Math.min(1, Math.abs(dE - W.combD) / 150) - (dE <= 150 ? 0.5 : 0) },
    jjScarlet:   { r: 1, gate: (c) => c.T * W.scarlet >= W.scarletCost },
    jjHate:      { r: 0, gate: (c) => c.T === 0 && c.P === 0 },
    dioFreeze:   { r: 0, gate: (c) => c.e.atkT <= W.preT || !!c.e.action },
    dioMonkey:   { r: 1, gate: (c) => c.T + c.B >= W.evadeMin },
    trIgnore:    { r: 1, gate: (c) => c.T + c.B >= W.evadeMin },
    trFridge:    { r: 0, gate: (c) => pathDist(c.e, c.u.x + c.u.facing * 30, c.u.y) <= W.pathR,
                   move: (c, x, y) => 1 - Math.min(1, pathDist(c.e, x, y) / 160) },
    lzPad:       { r: 0, gate: (c) => c.e.moving && !c.e.blocked('blocksMove') && !c.e.airborne }, // 위치가 무작위 → 상대가 움직이는 동안
    daoUfo:      { r: 0, gate: (c) => { const L = c.e.skills.map((s, i) => [s, c.e.skillT[i]]).filter(([s]) => !s.hidden); return L.length > 0 && L.filter(([, t]) => t > 0.5).length / L.length >= W.ufoMin; } },
    daoMine:     { r: 0, gate: (c) => pathDist(c.e, c.u.x, c.u.y) <= W.pathR + 20, move: (c, x, y) => 1 - Math.min(1, pathDist(c.e, x, y) / 160) },
    aoChase:     { r: 0, gate: (c) => c.d <= W.nearD },
    aoSlam:      { r: 0, gate: (c) => c.T === 0 && c.d >= 100, move: (c, x, y, dE) => dE >= 120 && dE <= 260 ? 1 : -Math.min(1, (dE < 120 ? 120 - dE : dE - 260) / 120) },
    aoCloset:    { r: 0, gate: (c) => c.e.moving && !c.e.blocked('blocksMove') && !c.e.airborne },
    aoDoor:      { r: 0, gate: (c) => corner(c.b, c.e.x, c.e.y, W.wallNear) >= 1 },
    jackStep:    { r: 1, gate: (c) => c.T + c.B >= W.evadeMin },
    dtShot:      { r: 0, gate: (c) => c.d <= 130,   // 달타냥 가이드 샷: 산탄은 가까워야 아픔 → 상대가 가까울 때만 (너무 미루면 gateMax 뒤 그냥 씀)
                   move: (c, x, y, dE) => 1 - Math.min(1, Math.abs(dE - 70) / 160) },
    dtQuick:     { r: 0, gate: (c) => c.d <= 150 },
  };
  // 스킬 지식 표에서 기술별 기준이 있는 스킬은 일반 준비 이동에서 빼고 기준대로 처리

  // ---------- 길찾기: 장애물 격자(blockAt 표본) + 상대 위치에서 퍼지는 경로 거리 ----------
  function getGrid(b, u) {
    const P = b.play || AR, C = W.cell, pad = Math.round(u.pad / 4) * 4; const M = b._aiG || (b._aiG = {}); let G = M[pad];
    if (!G || G.w !== Math.ceil(P.w / C) || b.time >= G.t) {
      const w = Math.ceil(P.w / C), h = Math.ceil(P.h / C), blk = G && G.w === w ? G.blk : new Uint8Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = P.x + (i + 0.5) * C, y = P.y + (j + 0.5) * C, q = b.clampPos(x, y, pad, u);
        blk[j * w + i] = (Math.abs(q.x - x) > 1 || Math.abs(q.y - y) > 1 || b.blockAt(x, y - 4, 8 + pad)) ? 1 : 0; }
      G = M[pad] = { pad, w, h, blk, t: b.time + W.gridT, P, dist: new Int32Array(w * h) };
    }
    return G;
  }
  // 경로 거리 장: 비용 10(직선)·14(대각선), 버킷 큐. 대각선은 양옆이 열려 있을 때만.
  function distField(G, tx, ty) {
    const { w, h, blk, dist, P } = G, C = W.cell, INF = 1e9; dist.fill(INF);
    const ci = Math.max(0, Math.min(w - 1, Math.floor((tx - P.x) / C))), cj = Math.max(0, Math.min(h - 1, Math.floor((ty - P.y) / C)));
    const buckets = [[cj * w + ci]]; dist[cj * w + ci] = 0; let lim = 0;
    for (let d = 0; d <= lim; d++) { const q = buckets[d]; if (!q) continue;
      for (let n = 0; n < q.length; n++) { const id = q[n]; if (dist[id] !== d) continue; const i = id % w, j = (id / w) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = i + di, c = j + dj; if (a < 0 || c < 0 || a >= w || c >= h) continue;
          const nid = c * w + a; if (blk[nid]) continue; if (di && dj && (blk[j * w + a] || blk[c * w + i])) continue;
          const nd = d + (di && dj ? 14 : 10); if (nd < dist[nid]) { dist[nid] = nd; (buckets[nd] || (buckets[nd] = [])).push(nid); if (nd > lim) lim = nd; } } } }
    G.dist = dist; return G;
  }
  const losClear = (b, u, x0, y0, x1, y1) => { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 14); for (let i = 1; i < n; i++) { const t = i / n; if (b.blockAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - 4, 6 + u.pad)) return false; } return true; };
  // (x,y)에서 상대까지의 '걸어서' 거리: 사선이 트이면 직선, 막히면 경로 거리(둘 중 큰 값)
  function walkDist(G, x, y, fx, fy, los) {
    const e = Math.hypot(x - fx, y - fy); if (los) return e;
    const C = W.cell, i = Math.max(0, Math.min(G.w - 1, Math.floor((x - G.P.x) / C))), j = Math.max(0, Math.min(G.h - 1, Math.floor((y - G.P.y) / C))), d = G.dist[j * G.w + i];
    return d >= 1e9 ? e + 200 : Math.max(e, d * C / 10);
  }


  // ---------- 명중 후 후속 이동 (t348u): 내 이동이 결과에 영향을 주는 동안 최우선 점수 ----------
  //  반환 0~1 (또는 -1~1). 해당 상태가 없으면 null.
  function slamStep(b, e, dx, dy) { // 조종된 상대가 이 방향으로 벽에 닿는지(최대 6걸음) / 얼마나 가까워지는지
    if (!dx && !dy) return -0.2;
    let px = e.x, py = e.y;
    for (let k = 1; k <= 6; k++) {
      const nx = px + dx, ny = py + dy, q = b.clampPos(nx, ny, e.pad, e), bl = b.blockAt && b.blockAt(nx, ny - 4, 9 + e.pad);
      if (bl || Math.abs(q.x - nx) > 0.3 || Math.abs(q.y - ny) > 0.3) return k === 1 ? 1 : Math.max(0.55, 1 - 0.08 * k);
      px = q.x; py = q.y;
    }
    const P = b.play || AR, pd = e.pad, L = P.x + 14 + pd, R = P.x + P.w - 14 - pd, T = P.y + 26 + pd, Btm = P.y + P.h - 8 - pd * 0.5;
    const dw = (x, y) => Math.min(x - L, R - x, y - T, Btm - y);
    let closer = (dw(e.x, e.y) - dw(px, py)) / Math.max(16, Math.hypot(dx, dy) * 6);
    const sp = Math.hypot(dx, dy) || 1, sx = dx / sp, sy = dy / sp;
    for (let t = 10; t <= 160; t += 10) if (b.blockAt(e.x + sx * t, e.y + sy * t - 4, 9 + e.pad)) { closer = Math.max(closer, 1 - t / 160); break; }
    return Math.max(-1, Math.min(0.5, closer));
  }
  const FOES_CTL = (b, u) => b.u.find(o => o.team !== u.team && !o.dead && !o.hidden && o.status && o.status('control') && o.status('control').src === u);
  const FOLLOW = {
    control: (b, u) => { const e = FOES_CTL(b, u); return e && !e.airborne && !e.climb && !e.inTrain ? e : null; },
    ghost:   (b, u) => { const G = u.ghostChain; return G && !u.action && G.e && !G.e.dead ? G.e : null; },
    spirit:  (b, u) => u.spirit && !u.dead ? (b.enemy(u)) : null,
    slNext:  (b, u) => u.slNext && !u.dead ? (b.enemy(u)) : null,
    jsFixed: (b, u) => { const e = b.enemy(u); return e && e.status && e.status('jsFixed') ? e : null; },
    lamp:    (b, u) => { const L = b.jko && b.jko.lamps && b.jko.lamps.find(p => p.owner === u && p.state === 'wait'); return L || null; },
    cc:      (b, u) => { const e = b.enemy(u); if (!e || !e.statuses) return null; return e.statuses.find(s => {
      if (s.src !== u || s.id === 'control' || s.id === 'confusion') return false;
      const d = typeof STATUS_DEFS !== 'undefined' && STATUS_DEFS[s.id]; if (!d) return false;
      const bm = d.blocksMove === true || (typeof d.blocksMove === 'function' && d.blocksMove(e, s));
      const ba = d.blocksAct === true || (typeof d.blocksAct === 'function' && d.blocksAct(e, s));
      return bm || ba;
    }) ? e : null; },
  };
  function followOf(b, u) { const o = {}; for (const k in FOLLOW) { const v = FOLLOW[k](b, u); if (v) o[k] = v; } return o; }
  function followScore(b, u, x, y, th, F) {
    if (!F || !Object.keys(F).length) return 0;
    let best = -1;
    if (F.control) {
      const e = F.control, dt = W.hz;
      let dx = 0, dy = 0;
      if (th != null) { const q = b.clampPos(u.x + Math.cos(th) * u.speed * dt, u.y + Math.sin(th) * u.speed * dt, u.pad, u); dx = q.x - u.x; dy = q.y - u.y; }
      let f = slamStep(b, e, dx, dy);
      // 나와 상대가 이미 벽에 붙어 밀어 넣을 이동량이 없으면, 한 걸음 빠져 다시 들이받는다
      if (f < 0.55) {
        const P = b.play || AR, pd = e.pad, L = P.x + 14 + pd, R = P.x + P.w - 14 - pd, T = P.y + 26 + pd, Btm = P.y + P.h - 8 - pd * 0.5;
        const sides = [[e.x - L, -1, 0], [R - e.x, 1, 0], [e.y - T, 0, -1], [Btm - e.y, 0, 1]]; sides.sort((a, c) => a[0] - c[0]);
        const [wd, sx, sy] = sides[0];
        if (wd < 18 && (dx * -sx + dy * -sy) > 0.4) f = Math.max(f, 0.62);
      }
      best = Math.max(best, f);
    }
    if (F.ghost) { const t = F.ghost, body = 15 * ((u.size || 1) + (t.size || 1)), d0 = Math.hypot(u.x - t.x, u.y - t.y), d1 = Math.hypot(x - t.x, y - t.y); best = Math.max(best, d1 <= body ? 1 : Math.max(-1, (d0 - d1) / Math.max(1, u.speed * W.hz))); }
    if (F.spirit) { const t = F.spirit, sl = u.skills.find(s => s.id === 'spirit'), R = ((sl && sl.air) || {}).range || 90, d1 = Math.hypot(x - t.x, y - t.y); best = Math.max(best, d1 <= R + (u.pad || 0) + (t.pad || 0) ? 1 : Math.max(-1, 1 - (d1 - R) / 120)); }
    if (F.slNext) { const t = F.slNext, R = 64, d1 = Math.hypot(x - t.x, (y - t.y) / 0.8); best = Math.max(best, d1 <= R + (t.pad || 0) ? 1 : Math.max(-1, 1 - (d1 - R) / 100)); }
    if (F.jsFixed) { const t = F.jsFixed, R = u.reach || 50, d1 = Math.hypot(x - t.x, y - t.y); best = Math.max(best, d1 <= R ? 1 : Math.max(-1, 1 - (d1 - R) / 120)); }
    if (F.lamp && b.enemy(u)) { const L = F.lamp, e = b.enemy(u), far = Math.min(1, Math.hypot(x - L.x, y - L.y) / 280);
      const bet = ((e.x - x) * (L.x - x) + (e.y - y) * (L.y - y)) > 0 && ((e.x - L.x) * (x - L.x) + (e.y - L.y) * (y - L.y)) > 0;
      const w = wallBehind(b, e, e.x, e.y, e.x * 2 - L.x, e.y * 2 - L.y, 70);
      best = Math.max(best, 0.35 * far + (bet ? 0.35 : 0) + (w ? 0.3 : 0)); }
    if (F.cc && !F.control && !F.slNext && !F.jsFixed && !F.ghost && !F.spirit) { const t = F.cc, R = u.st.range < MELEE ? (u.reach || 60) : Math.min(u.st.range || 120, 160), d1 = Math.hypot(x - t.x, y - t.y);
      best = Math.max(best, d1 <= R ? 0.85 : Math.max(-1, 1 - (d1 - R) / 120)); }
    return W.follow * best;
  }
  // ---------- 기믹 스테이지 주의 (적당한 감점, 무조건 회피 아님) ----------
  function gimmickAt(b, u, x, y, th) {
    let d = 0;
    const z = b.zoneAt && b.zoneAt(x, y); if (z && z.oxygen && !(u && u.o2 > 1.2)) d = Math.max(d, 0.55);
    if (b.iceSegs && b.iceSegs.length) { const P = b.play || AR, pd = (u && u.pad) || 0, m = 22;
      for (const s of b.iceSegs) { if (!s.dead) continue;
        const near = s.side === 'left' ? x - (P.x + 14 + pd) < m : s.side === 'right' ? P.x + P.w - 14 - pd - x < m : s.side === 'top' ? y - (P.y + 26 + pd) < m : P.y + P.h - 8 - pd * 0.5 - y < m;
        const along = s.side === 'left' || s.side === 'right' ? y : x; if (near && along >= s.a0 && along < s.a1) d = Math.max(d, 1); } }
    if (b.stage && b.stage.circle && !SKIP.has(b.stageId)) { const C = b.stage.circle, R = (b.circleR ? b.circleR() : C.r0) - 16, distC = Math.hypot(x - C.cx, y - C.cy); if (R < 1e8 && distC > R - 28) d = Math.max(d, 0.45 + 0.4 * Math.min(1, (distC - (R - 28)) / 28)); }
    if (b.stage && b.stage.landShock) { for (const o of b.u) { if (o === u || o.dead || !o.air || !o.air.dur) continue; const left = o.air.dur - o.air.t; if (left > 0.55 || left < 0) continue;
      if (Math.hypot(x - o.x, (y - o.y) / 0.7) < b.stage.landShock.r + 8) d = Math.max(d, 0.6); } }
    if (b.tw && b.tw.hatch && b.tw.T) { const H = b.tw.hatch, h = b.tw.T.hatch; if (H.phase && H.phase !== 'closed' && x > h.x && x < h.x + h.w && y > h.y && y < h.y + h.h) d = Math.max(d, H.phase === 'closing' ? 0.7 : 1); }
    if (b.sub && (b.sub.phase === 'arrive' || b.sub.phase === 'depart')) { const T = b.sub.S.train, x0 = b.sub.x0, x1 = x0 + b.sub.L; if (x > x0 - 20 && x < x1 + 20 && y > T.y - 8 && y < T.y + T.h + 8 && !(u && u.inTrain)) d = Math.max(d, 0.85); }
    if (b.claw && b.claw.crane) { const Cr = b.claw.crane, R = (b.claw.C && b.claw.C.grabR) || 42; if ((Cr.state === 'aim' || Cr.state === 'drop' || Cr.state === 'side') && Math.hypot(x - Cr.x, y - Cr.y) < R + 16) d = Math.max(d, Cr.state === 'drop' ? 0.85 : 0.55); }
    if (b.bbq && b.bbq.C) { const C = b.bbq.C; let on = false; for (const m of b.bbq.meats) { if (m.state === 'gone') continue; const dx = (x - m.x) / C.rx, dy = (y - m.y) / C.ry; if (dx * dx + dy * dy < 1) { on = true; break; } }
      if (!on) d = Math.max(d, 0.35 + 0.35 * Math.min(1, ((u && u.bbqHeat) || 0) / 80)); }
    if (b.cls && (b.cls.phase === 'look' || b.cls.phase === 'warn') && th != null) d = Math.max(d, b.cls.phase === 'look' ? 0.7 : 0.4);
    return d;
  }

  // 후보 하나의 점수. 반환 { s: 점수, hurt: 맞는 감점 합 }
  function score(b, u, e, foes, paths, th, ctx) {
    const N = W.steps, dt = W.hz / N, sp = u.speed, z = b.airZ ? b.airZ(u) : 0;
    let x = u.x, y = u.y, hurt = 0, skHurt = 0, projS = 0, rawB = 0, gain = 0, dealG = 0, blocked = 0, moved = 0;
    const hitP = new Set(), hitT = new Set(), hitF = new Set(); let dealt = false, bumped = false;
    for (let k = 1; k <= N; k++) {
      const t = k * dt;
      if (th != null) { let nx = x + Math.cos(th) * sp * dt, ny = y + Math.sin(th) * sp * dt; const p = b.clampPos(nx, ny, u.pad, u); nx = p.x; ny = p.y;
        if (b.blockAt(nx, ny - 4, 8 + u.pad)) { blocked++; } else { moved += Math.hypot(nx - x, ny - y); x = nx; y = ny; } }
      // 1) 투사체 (상대 팀, 유도·필중 제외)
      if (!ctx.noRanged) for (const p of b.proj) { if (p.life <= 0 || p.done || p.homing || !p.src || p.src.team === u.team || hitP.has(p) || (p.hitSet && p.hitSet.has(u))) continue;
        if (p.life < t - dt) continue; const vx = p.vx || 0, vy = p.vy || 0; if (!vx && !vy && !p.r) continue;
        const px = p.x + vx * t, py = p.y + vy * t, R = (p.r || (p.pierce ? 18 : 12)) + (p.r ? u.pad * 0.6 : 0) + 3;
        if (Math.hypot(x - px, y - 18 - z - py) < R) { hitP.add(p); const h = Math.max(W.hitMin, pct(p.dmg || 0, u) * W.hitK); hurt += h; skHurt += h; projS += h; } }
      // 2) 상대 예고 판정 (끝나는 순간 그 안에 있으면)
      for (const T of b.tele) { if (T.team === u.team || hitT.has(T)) continue; const K = T.sk && T.src ? kb(T.sk) : null; if (K && K.sure) continue;
        const left = T.dur - T.t, tail = K && K.dash && T.type === 'line' ? 0.3 : 0; if (left + tail < t - dt || left > t) continue; // 돌진 예고: 예고가 끝난 뒤 돌진하는 동안도 위험
        if (inTele(T, x, y, u.pad + (K ? W.telePad : 0))) { hitT.add(T); const h = K ? kHurt(K, T.src, u) + (K.wall && wallBehind(b, u, x, y, T.src.x, T.src.y, 60) ? W.wallHit : 0) : W.tele; hurt += h; skHurt += h; } }
      // 2-2) 예고 없는 근접 스킬: 시전 직후 시전자 주변 (여러 번 때리면 안에 머문 단계 수만큼)
      for (let i = 0; i < foes.length; i++) { const f = foes[i], C = f.aiCast; if (!C || b.time - C.t > W.castWin) continue; const K = kb(C.slot); if (!K.zone) continue;
        const fp = paths[i][k - 1], R = (K.selfR || K.hi) + u.pad + 6; if (Math.hypot(x - fp.x, y - fp.y) < R && (K.hits > 1 || !hitF.has('z' + i))) { hitF.add('z' + i); const h = kHurt(K, f, u) / (K.hits > 1 ? N : 1) + (K.wall && wallBehind(b, u, x, y, fp.x, fp.y, 60) ? W.wallHit / N : 0); hurt += h; skHurt += h; } }
      // 3) 상대 근접 평타·돌진·몸 충돌
      for (let i = 0; i < foes.length; i++) { const f = foes[i], fp = paths[i][k - 1], d = Math.hypot(x - fp.x, y - fp.y), body = 15 * (u.size + f.size) + 2;
        if (f.airborne || f.hidden) continue;
        if (fp.dash && d < body + 6 && !hitF.has(f)) { hitF.add(f); const h = Math.max(W.dash, pct(f.st.atk * 1.5, u) * W.hitK); hurt += h; skHurt += h; continue; }
        if (!hitF.has(f) && f.st.range < MELEE && !f.blocked('blocksAct') && !f.action && f.atkT <= t && d <= f.reach) { hitF.add(f); hurt += pct(f.st.atk, u) * W.hitK * W.basic; rawB += pct(f.st.atk, u); }
        else if (!hitF.has(f) && !b.modeB && d < body && (f.bumpT || 0) <= t) { hitF.add(f); hurt += pct(f.st.atk * 0.85, u) * W.hitK * W.bump; rawB += pct(f.st.atk * 0.85, u); } }
      // 4) 내 공격 (주 상대 기준, 처음 들어가는 단계일수록 높게)
      const ep = paths[ctx.ei][k - 1], de = Math.hypot(x - ep.x, y - ep.y), early = 1 - W.early * (k - 1) / Math.max(1, N - 1);
      if (!dealt && !e.airborne && u.st.range < MELEE && u.atkT <= t && de <= u.reach) { dealt = true; dealG += pct(u.st.atk, e) * W.dealK * early; }
      if (!bumped && !b.modeB && !e.airborne && de < 15 * (u.size + e.size) + 2 && (u.bumpT || 0) <= t) { bumped = true; dealG += pct(u.st.atk * 0.85, e) * W.dealK * early; }
    }
    const ep = paths[ctx.ei][N - 1], dEnd = Math.hypot(x - ep.x, y - ep.y), los = losClear(b, u, x, y, ep.x, ep.y);
    if (los) gain += dealG; // 벽 너머로는 못 때림
    const wd = walkDist(ctx.G, x, y, ep.x, ep.y, los);
    if (ctx.skillReady && los && dEnd <= ctx.skillR) gain += W.skill;
    // [1순위] 곧 쓸 내 스킬이 맞기 좋은 자리
    const f1 = followScore(b, u, x, y, th, ctx.F);
    let p1 = ctx.prep.length || ctx.rule.length ? -Infinity : 0;
    for (const P of ctx.prep) { const K = P.K, d = los ? dEnd : wd; let f;
      if (!los && (K.line || K.dash || K.fan || u.st.range >= MELEE)) f = -Math.min(1, Math.max(20, wd - K.hi) / 120); // 사선 막힘
      else if (d >= K.lo && d <= K.hi) { const mid = K.selfR ? Math.min(K.hi, K.selfR * 0.5) : K.fan ? Math.max(K.lo, Math.min(K.hi, K.fan.len * 0.5)) : (K.lo + K.hi) / 2;
        f = 1 - W.prepC * Math.min(1, Math.abs(d - mid) / Math.max(20, (K.hi - K.lo) / 2)); if (K.wall && (K.dash || K.line) && wallBehind(b, e, ep.x, ep.y, x, y, 70)) f += W.prepWall / W.prep; }
      else f = -Math.min(1, (d < K.lo ? K.lo - d : d - K.hi) / 120);
      p1 = Math.max(p1, W.prep * P.w * f); }
    for (const R of ctx.rule) { const f = R.fn(R.c, x, y, dEnd, ep); if (p1 === -Infinity) p1 = W.prep * W.ruleW * f; else p1 = Math.max(p1, W.prep * W.ruleW * f); } // 기술별 기준 준비 이동
    if (u.st.range < MELEE) { if (ctx.wd0 > u.reach) gain += W.approach * Math.max(-1, Math.min(1, (ctx.wd0 - wd) / Math.max(1, sp * W.hz))); }
    else if (!los) gain += W.band * Math.max(-1, Math.min(1, (ctx.wd0 - wd) / Math.max(1, sp * W.hz))); // 사선이 막힘: 트일 때까지 경로로 접근
    else gain += W.band * Math.max(0, 1 - Math.abs(dEnd - ctx.ideal) / 120); // 사선 트임: 알맞은 사격 거리에 가까울수록
    // 위치
    let pos = 0;
    if (th != null && (blocked >= 2 || moved < sp * W.hz * 0.4)) pos -= W.wall;
    pos -= W.gimmick * gimmickAt(b, u, x, y, th);
    const P = b.play || AR, nL = x - P.x < W.margin + u.pad + 14, nR = P.x + P.w - x < W.margin + u.pad + 14, nT = y - P.y < W.margin + u.pad + 26, nB = P.y + P.h - y < W.margin + u.pad + 8;
    const nh = (nL || nR ? 1 : 0) + (nT || nB ? 1 : 0); if (nh === 2) pos -= W.corner; else if (nh === 1) pos -= W.edge;
    return { s: gain - hurt + pos, hurt, skHurt, projS, rawB, p1, f1, stuck: th != null && (blocked >= 2 || moved < sp * W.hz * 0.4), x, y };
  }

  // 판단 + 이동 방향 적용. 반환 true = 이번 스텝은 제자리
  function steer(b, u, e) {
    const A = u.ai || (u.ai = { next: 0, k: 0, last: 0, rev: [] });
    if (b.time + 1e-9 >= A.next) { A.next = b.time + W.period; decide(b, u, e, A); }
    if (b.soc && window.StageExt4 && StageExt4.SOCCER.aiSteer) { const r = StageExt4.SOCCER.aiSteer(b, u, e, A, W); if (r != null) return r; } // 축구장: 공 구역별 수비·공격 (null = 아래 전투·회피 이동)
    if (b.bey && window.StageExt5 && StageExt5.BEY.aiSteer) { const r = StageExt5.BEY.aiSteer(b, u, e, A, W); if (r != null) return r; } // 팽이 경기장: 돌진 노리기·피하기·바퀴 끊기 (null = 아래 전투·회피 이동)
    if (b.bb && window.StageExt7 && StageExt7.BB.aiSteer) { const r = StageExt7.BB.aiSteer(b, u, e, A, W); if (r != null) return r; } // 농구장: 공 쟁탈·슛 포인트·길 막기·뺏기 (null = 아래 전투·회피 이동)
    if (b.bil && window.BILLIARD && BILLIARD.aiSteer) { const r = BILLIARD.aiSteer(b, u, e, A, W); if (r != null) return r; } // 당구장: 여유 있을 때 샷 (null = 아래 전투·회피 이동)
    if (A.k === 0) return true;
    u.dir = DIRS[A.k]; // 빙판 관성·벽 튕김은 기존 이동 코드가 처리
    return false;
  }
  // 판단에 쓰는 공통 준비 (상대 경로·스킬 준비·길찾기 거리). 상대가 없으면 null
  function mkCtx(b, u, e) {
    const foes = b.foes(u).filter(f => !f.hidden), N = W.steps, dt = W.hz / N;
    if (!foes.length || !e || e.dead) return null;
    let ei = foes.indexOf(e); if (ei < 0) { foes.push(e); ei = foes.length - 1; }
    const paths = foes.map(f => foePath(b, f, N, dt));
    const prep = [], rule = [], cc = { b, u, e, d: Math.hypot(u.x - e.x, u.y - e.y) };
    for (let i = 0; i < u.skills.length; i++) { const sl = u.skills[i]; if (sl.hidden || u.skillT[i] > W.prepT) continue; const RU = RULES[sl.id]; if (RU) { if (RU.move) rule.push({ fn: RU.move, c: cc }); continue; } const K = kb(sl); if (K.hi == null || K.dmg <= 0 || K.sure) continue;
      prep.push({ K, w: Math.max(0.5, Math.min(2, (pct(K.dmg * u.st.atk * K.hits, e) + K.cc * 5) / 20)) }); }
    const skillReady = u.skills.some((s, i) => u.skillT[i] <= 0 && !s.hidden && kb(s).hi == null);
    const G = distField(getGrid(b, u), e.x, e.y), los0 = losClear(b, u, u.x, u.y, e.x, e.y);
    const ctx = { ei, G, wd0: walkDist(G, u.x, u.y, e.x, e.y, los0), ideal: Math.max(e.reach + 40, Math.min(u.st.range * 0.75, u.st.range - 20)), prep, rule, F: followOf(b, u), noRanged: u.skills.some((s, i) => s.id === 'trTrough' && u.skillT[i] <= 0), skillReady, skillR: u.st.range < MELEE ? u.reach + 60 : u.st.range + 30 };
    // 설치·끌려가기 중 이동 기준: 지뢰를 까는 동안 상대 경로 위로, 요술 램프에 끌려가기 전엔 램프에서 멀리
    if (u.daoMineT) rule.push({ fn: RULES.daoMine.move, c: cc });
    const LP = b.jko && b.jko.lamps && b.jko.lamps.find(L => L.owner === u && L.state === 'wait'); if (LP) rule.push({ fn: (c, x, y) => Math.min(1, Math.hypot(x - LP.x, y - LP.y) / 300), c: cc });
    return { foes, paths, ctx };
  }
  function decide(b, u, e, A) {
    const M = mkCtx(b, u, e); if (!M) { A.k = 0; A.hurt = 0; return; }
    const { foes, paths, ctx } = M;
    while (A.rev.length && A.rev[0] < b.time - 1) A.rev.shift();
    const res = DIRS.map(th => score(b, u, e, foes, paths, th, ctx)), stayHurt = res[0].skHurt;
    A.hurt = stayHurt; // 당구장 AI: 위험하면 샷보다 회피
    // 이미 시전된 기술 범위(예고·투사체·돌진·예고 없는 근접기)에 들어가는 후보는 1순위 전에 제외. 안전한 후보가 없으면 피해가 가장 적은 후보만 남김.
    let skMin = Infinity; for (const r of res) if (r.skHurt < skMin) skMin = r.skHurt;
    const cut = skMin <= 1e-9 ? 0 : skMin;
    const hasF = !!(ctx.F && Object.keys(ctx.F).length);
    const stance = inStance(b, u, e, ctx, stayHurt, hasF);
    const bear = Math.atan2(u.y - e.y, u.x - e.x);
    if (A.bear != null && angDiff(bear, A.bear) < 0.25) A.bearT = (A.bearT || 0) + W.period; else { A.bear = bear; A.bearT = 0; }
    if (stance) {
      if (!A.stUntil || b.time >= A.stUntil - 1e-9) {
        const h = stanceSeed(b, u); A.stSide = (h & 1) ? 1 : -1; A.stPhase = h & 3; A.stUntil = b.time + W.stanceHold; A.stK = -1;
      }
    } else { A.stUntil = 0; A.stK = -1; }
    let f1max = -Infinity; for (let k = 0; k < DIRS.length; k++) if (res[k].skHurt <= cut + 1e-9 && res[k].f1 > f1max) f1max = res[k].f1;
    let p1max = -Infinity; for (let k = 0; k < DIRS.length; k++) if (res[k].skHurt <= cut + 1e-9 && (!hasF || res[k].f1 >= f1max - W.followTier) && res[k].p1 > p1max) p1max = res[k].p1;
    let best = 0, bs = -Infinity, free = 0, fs = -Infinity; // free = 안전 필터만 적용했을 때 고를 후보
    const hold = stance && A.stK > 0 && b.time < A.stUntil && res[A.stK] && res[A.stK].skHurt <= cut + 1e-9 && !res[A.stK].stuck;
    for (let k = 0; k < DIRS.length; k++) {
      let s = res[k].s;
      if (k > 0) {
        s += W.move; if (k === A.last) s += W.keep;
        if (stayHurt > 0 && res[k].skHurt === 0) s += W.dodge;
        if (A.last > 0 && k !== A.last) { s -= W.turn; if (angDiff(DIRS[k], DIRS[A.last]) > 1.75) s -= W.reverse + W.osc * A.rev.length; }
      }
      if (stance) s += stanceScore(b, u, e, res[k].x, res[k].y, DIRS[k], A, ctx.ideal);
      if (res[k].skHurt > cut + 1e-9) continue;
      if (s > fs + 1e-9) { fs = s; free = k; }
      if (hasF && res[k].f1 < f1max - W.followTier) continue; // 후속 동작(벽에 꽂기 등)에서 밀리는 후보 제외
      if (res[k].p1 < p1max - W.tier) continue; // 1순위(내 스킬 준비)에서 밀리는 후보는 제외
      if (hold) continue;
      if (s > bs + 1e-9) { bs = s; best = k; }
    }
    if (hold) { best = A.stK; bs = res[best].s; }
    if (stance) { b.stats.aiStance = (b.stats.aiStance || 0) + 1; if (A.stK !== best && A.stK > 0) b.stats.aiStanceTurn = (b.stats.aiStanceTurn || 0) + 1; A.stK = best; }
    if (hasF && res[best] && res[best].f1 > 0) b.stats.aiFollow = (b.stats.aiFollow || 0) + 1;
    if (best !== free) b.stats.aiPrep = (b.stats.aiPrep || 0) + 1;
    for (let k = 0; k < DIRS.length; k++) if (res[k].skHurt + 1e-9 < res[best].skHurt) { b.stats.aiPrepIn = (b.stats.aiPrepIn || 0) + 1; break; } // 1순위 때문에 더 위험한 기술 범위에 들어감
    b.stats.aiDec = (b.stats.aiDec || 0) + 1;
    if (A.last > 0 && best !== A.last) b.stats.aiTurn = (b.stats.aiTurn || 0) + 1;
    if (best > 0 && A.last > 0 && angDiff(DIRS[best], DIRS[A.last]) > 1.75) A.rev.push(b.time);
    if (stayHurt > 0 && best > 0 && res[best].skHurt === 0) b.stats.aiDodge = (b.stats.aiDodge || 0) + 1;
    A.k = best; if (best > 0) A.last = best; A.score = bs;
  }
  // 시전 미루기 (AI 모드에서 기존 자동 판단이 '쓴다'고 했을 때만 불림). true = 지금 씀
  function gate(b, u, e, slot, i) {
    const R = RULES[slot.id]; if (!R || !e || e.dead) return true;
    const A = u.ai || (u.ai = { next: 0, k: 0, last: 0, rev: [] }), G = A.gw || (A.gw = {});
    const M = mkCtx(b, u, e); let T = 0, P = 0, B = 0;
    if (M) { const r = score(b, u, e, M.foes, M.paths, null, M.ctx); T = r.skHurt; P = r.projS; B = r.rawB || 0; }
    const c = { b, u, e, d: Math.hypot(u.x - e.x, u.y - e.y), T, P, B };
    let ok = false; try { ok = !!R.gate(c); } catch (_) { ok = true; }
    const w = G[i]; if (ok) { if (w) delete G[i]; return true; }
    if (!w || b.time - w.last > W.gateGap) { G[i] = { t0: b.time, last: b.time }; b.stats.aiHold = (b.stats.aiHold || 0) + 1; return false; }
    w.last = b.time; if (b.time - w.t0 >= (R.r ? W.gateMaxR : W.gateMax)) { delete G[i]; b.stats.aiHoldMax = (b.stats.aiHoldMax || 0) + 1; return true; }
    return false;
  }
  // 퐁 밀어 차기·글러브(자동, 스킬 루프 밖): 차는 방향이 상대 쪽이 아니면 잠깐 참음. true = 이번엔 차지 않음
  function pongHold(b, u, dd) {
    if (!active(b, u)) return false; const e = b.foes(u).find(f => !f.dead && !f.hidden && !f.summon); if (!e) return false;
    const dx = e.x - u.x, dy = e.y - u.y, along = dx * dd[0] + dy * dd[1], perp = Math.abs(dx * dd[1] - dy * dd[0]);
    const A = u.ai || (u.ai = { next: 0, k: 0, last: 0, rev: [] }), G = A.gw || (A.gw = {});
    if (along > 0 && perp < 60) { delete G.pg; return false; }
    const w = G.pg; if (!w || b.time - w.last > W.gateGap) { G.pg = { t0: b.time, last: b.time }; b.stats.aiHold = (b.stats.aiHold || 0) + 1; return true; }
    w.last = b.time; if (b.time - w.t0 >= W.gateMax) { delete G.pg; b.stats.aiHoldMax = (b.stats.aiHoldMax || 0) + 1; return false; }
    return true;
  }
  const steerG = (b, u, e) => withGene(b, u, () => steer(b, u, e)), gateG = (b, u, e, slot, i) => withGene(b, u, () => gate(b, u, e, slot, i)), pongHoldG = (b, u, dd) => withGene(b, u, () => pongHold(b, u, dd));
  window.AIMODE = { W, W0, SKIP, RULES, FOLLOW, GENE, active, steer: steerG, gate: gateG, pongHold: pongHoldG, kb }; // kb: 스킬 지식 표 (확인용)
})();
