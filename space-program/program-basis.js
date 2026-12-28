"use strict";

const programBasis = (() => {
  const sources = {
    schoolLaw:["법령","고등학교 이하 각급 학교 설립·운영 규정","제3조·별표 1","https://www.law.go.kr/LSW/flDownload.do?flSeq=162752115"],
    schoolAct:["법령","고등학교 이하 각급 학교 설립·운영 규정 제3조","교사 기준면적과 교육감 완화 조건","https://law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1016738129"],
    meals:["법령","학교급식법 시행규칙","제3조·별표 1 급식시설의 세부기준","https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=287709"],
    bb103:["비교 지침","영국 교육부 BB103","학교 면적 산정과 교실·특별교실·홀·지원시설의 구분","https://www.gov.uk/government/publications/area-guidelines-and-net-capacity"],
    museum:["비교 지침","Smithsonian Design Standards Vol. 1","§9 Museum/Exhibition 및 반입·수장 보안","https://nibs-s3-wbdg3-production.s3.us-east-1.amazonaws.com/FFC/SI/si_sds_vol1.pdf#page=68"],
    collections:["비교 지침","미국 국립공원관리청 Museum Handbook","수장·보존·전시 운영","https://home.nps.gov/subjects/museums/mh-introduction.htm"],
    auditorium:["비교 지침","WBDG Auditorium","객석·무대·지원 및 음향계획","https://legacy.wbdg.org/space-types/auditorium"],
    performanceLaw:["법령","공연법 제12조 및 시행령 제10조","설계검토와 등록 전 안전검사 적용 조건","https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1032585319"],
    housingLaw:["법령","주택건설기준 등에 관한 규정","제55조의2 주민공동시설","https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1032868573"],
    lh:["설계 사례","LH 공동주택 건설공사 단위세대 면적산출","전용·주거공용·기타공용·서비스 구분 사례","https://www.lh.or.kr/boardDownload.es?bid=0027&list_no=721948&seq=16#page=33"],
    officeGuide:["비교 지침","WBDG Office Building","업무·회의·직원지원·설비 공간 유형","https://legacy.wbdg.org/building-types/office-building"],
    gsa:["설계 사례","미국 GSA Fast Track Space","인원별 업무·집중·협업·지원 공간 모델","https://www.gsa.gov/real-estate/workplace-optimization/offerings/fast-track-space"],
    government:["공공청사 기준","정부청사관리규정 시행규칙 별표 1","정부청사 취득·배정면적에 적용되는 기준","https://www.law.go.kr/LSW/flDownload.do?flSeq=107394631"],
    access:["법령","장애인등편의법 시행령","별표 1 대상시설·별표 2 편의시설 종류 및 설치기준","https://www.law.go.kr/법령/장애인ㆍ노인ㆍ임산부등의편의증진보장에관한법률시행령"],
    fire:["법령","건축물의 피난·방화구조 등의 기준에 관한 규칙","용도·규모에 따른 피난·방화·복도·출구 검토","https://www.law.go.kr/법령/건축물의피난ㆍ방화구조등의기준에관한규칙"]
  };
  const room = (key,category,name,area,count,width,formula,plan,source,scope="실내") =>
    ({key,category,name,area,count,width,formula,plan,sources:source.split(" "),scope});
  const field = (id,label,value,min,max,unit) => ({id,label,value,min,max,unit});
  const up = (n, divisor) => Math.ceil(n/divisor);
  const rounded = (n,step=5) => Math.ceil(n/step)*step;
  const schoolArea = n => n<=240?7*n:n<=960?720+4*n:1680+3*n;
  const housingArea = n => n<100?null:n<1000?2.5*n:500+2*n;
  const near = (a,b,metres,text) => ({a,b,metres,text});
  const separate = (a,b,metres,text) => ({a,b,metres,text,separate:true});
  const sharedChecks = [
    "대지에서 주출입구·주요실·편의화장실까지 연속된 접근 경로를 확인합니다.",
    "출구 수, 피난 동선, 방화 구획과 복도 유효폭은 용도·층·면적을 확정한 뒤 검토합니다."
  ];

  const types = {
    school: {
      label:"초등학교", title:p=>`초등학교 ${p.classes}${p.special?"+특수"+p.special:""}학급 공간 프로그램`,
      description:"학년별 교실군, 특별교실, 돌봄·특수교육, 급식·체육 및 교직원 지원을 포함한 초등학교 모델입니다.",
      fields:[field("classes","일반학급",41,1,80,"학급"),field("perClass","일반학급당 학생",25,1,45,"명"),
        field("special","특수학급",1,0,12,"학급"),field("specialStudents","특수학급당 학생",6,1,18,"명"),
        field("mealTurns","급식 회전",3,1,6,"회")],
      sources:["schoolAct","schoolLaw","bb103","meals","access","fire"],
      zones:["학생 · 학년 출입 → 일반교실군 → 특별교실·도서실","방문 · 주출입 → 행정실·상담실, 학생 교실군은 통제",
        "급식 · 서비스 진입 → 검수·저장 → 전처리·조리 → 배식 → 식당 / 반납 → 세척"],
      rules:[near("class","teacher",12,"일반교실군과 교사실은 교사 접근과 학년 클러스터를 고려해 배치합니다."),
        near("science","sciencePrep",3,"과학실 준비실은 재료를 복도로 운반하지 않도록 과학실에 붙입니다."),
        near("steam","steamPrep",3,"STEAM 준비실은 교구 이동거리를 줄이고 장비 보관을 분리합니다."),
        near("art","artPrep",3,"미술실과 준비실은 재료·건조 중인 작품을 가까이 보관합니다."),
        near("entry","health",12,"보건실은 외부 이송이 쉬운 층에서 접근하고 학생 동선과 연결합니다."),
        near("special","accessible",10,"특수학급과 편의화장실의 접근 경로를 짧게 잡습니다."),
        near("serve","dining",3,"배식대는 식당과 연결하고 반납이 배식 대기와 교차하지 않도록 봅니다."),
        separate("library","music",6,"도서실과 음악실 사이에 소음 완충을 둡니다.")],
      checks:["학급 정원과 돌봄 이용 인원, 특수교육 대상 학생의 지원 요구를 확정합니다.",
        "급식 회전 수, 검수·전처리·조리 및 반납·세척의 동선을 별표 1과 운영 계획에 맞춰 검토합니다.",
        "도서실·체육관을 개방할 경우 방과 후 독립 출입과 교실군 통제를 함께 봅니다.",...sharedChecks],
      references(p) {
        const n=p.classes*p.perClass+p.special*p.specialStudents;
        const formula=n<=240?"7 × N":n<=960?"720 + 4 × N":"1,680 + 3 × N";
        return [{label:"초등학교 교사 기준면적",value:schoolArea(n),formula:`${formula} · 입력 학급 기준 학생 ${n}명`,
          text:"설립·운영 규정 별표 1의 교사 면적 참조값입니다. 학교 인가 학생정원과 교육청·조례 적용 조건을 확인하세요.",source:"schoolLaw"}];
      },
      rooms(p) {
        const n=p.classes*p.perClass+p.special*p.specialStudents;
        const seats=up(n,p.mealTurns), modules=up(p.classes,6);
        return [
          room("class","일반교실","일반교실",63,p.classes,7,"기존 예제의 7 × 9m 모듈 × 일반학급 수","책상 재배치, 사물함, 외부 채광과 교실군 공용 학습공간을 함께 검토합니다.","bb103"),
          room("teacher","일반교실","교사실",31.5,modules,7,"교실 반 모듈 × 6학급당 1실","학년별 교실군을 담당하는 교직원 공간입니다.","bb103"),
          room("commons","일반교실","학년 공용학습실",63,modules,7,"교실 모듈 × 6학급당 1실","협동학습·분반 수업을 맡고 복도 통과 동선과 학습 영역을 구분합니다.","bb103"),
          room("practical","특별교실","실과실",94.5,1,7,"교실 1.5모듈 × 1실","작업대, 급배수, 환기와 재료 보관을 검토합니다.","bb103"),
          room("practicalPrep","특별교실","실과실 · 준비실",31.5,1,7,"교실 반 모듈 × 실과실 수","재료와 도구를 수납하고 실과실과 바로 연결합니다.","bb103"),
          room("science","특별교실","과학실",94.5,1,7,"교실 1.5모듈 × 1실","실험 수도, 안전설비, 교사의 감독 시야와 실험대 간 통로를 확인합니다.","bb103"),
          room("sciencePrep","특별교실","과학실 · 준비실",31.5,1,7,"교실 반 모듈 × 과학실 수","준비 작업대와 잠금 보관을 둡니다.","bb103"),
          room("steam","특별교실","STEAM 과학실",126,up(p.classes,24),7,"교실 2모듈 × 24학급당 1실","팀 제작, 장비 사용과 결과물 전시 구역을 나눕니다.","bb103"),
          room("steamPrep","특별교실","STEAM 과학실 · 준비실",31.5,up(p.classes,24),7,"교실 반 모듈 × STEAM 과학실 수","재료와 진행 중인 제작물을 보관합니다.","bb103"),
          room("music","예술교실","음악실",94.5,1,7,"교실 1.5모듈 × 1실","악기 반입 경로와 방음 완충, 취주·합창 배치를 확인합니다.","bb103"),
          room("musicPrep","예술교실","음악실 · 준비실",31.5,1,7,"교실 반 모듈 × 음악실 수","악기 보관함 깊이와 이동 여유를 반영합니다.","bb103"),
          room("art","예술교실","미술실",94.5,1,7,"교실 1.5모듈 × 1실","채광, 세척대, 재료와 작품 건조·보관이 필요합니다.","bb103"),
          room("artPrep","예술교실","미술실 · 준비실",31.5,1,7,"교실 반 모듈 × 미술실 수","세척과 건조를 교실의 수업 영역에서 분리합니다.","bb103"),
          room("library","돌봄·특수·공용","도서실",126,1,9,"교실 2모듈 × 1실","서가·독서·대출대와 방과 후 개방 동선을 구분합니다.","bb103"),
          room("multi","돌봄·특수·공용","다목적실",126,up(p.classes,24),9,"교실 2모듈 × 24학급당 1실","모둠 수업과 발표, 가구 적치 등 시간대별 전환을 검토합니다.","bb103"),
          room("care","돌봄·특수·공용","돌봄교실",63,up(p.classes,12),7,"교실 1모듈 × 12학급당 1실","보호자 인계와 방과 후 접근을 고려하고 실제 참가 예상 인원에 맞춥니다.","bb103"),
          room("special","돌봄·특수·공용","특수학급 교실",63,p.special,7,"교실 1모듈 × 특수학급 수","편의화장실, 상담·지원, 피난 지원과 일반교실 접근을 검토합니다.","schoolAct access"),
          room("entry","관리지원","주출입 홀",70,1,7,"출입·대기 초기 배정 70㎡","등하교 전이 공간과 방문자 관리점을 나눕니다.","bb103 access"),
          room("staff","관리지원","교무실",94.5,1,9,"교실 1.5모듈 × 1실","교직원 업무와 학생 접근 구간을 구분합니다.","bb103"),
          room("admin","관리지원","행정실",63,1,7,"교실 1모듈 × 1실","방문 민원·접수 구역을 주현관에 연결합니다.","bb103"),
          room("health","관리지원","보건실",63,1,7,"기존 예제의 교실 1모듈","침상과 처치 공간의 프라이버시를 확보하고 외부 이송을 고려합니다.","bb103"),
          room("counsel","관리지원","상담실",18,2,3,"상담 가구·접근 여유 18㎡ × 2실","대기 노출과 상담실 간 음성 전달을 줄입니다.","bb103"),
          room("toilet","관리지원","학생 화장실군",36,modules,6,"예비 36㎡ × 6학급당 1군","기구수와 편의시설은 층·인원·적용 기준으로 다시 산정합니다.","access"),
          room("accessible","관리지원","편의화장실",7,Math.max(1,p.special),2.5,"예비 7㎡ × 특수학급 수, 최소 1실","문 유효폭, 접근공간, 기구 위치와 회전공간을 확인합니다.","access"),
          room("dining","급식","식당",rounded(seats*1.35),1,18,`⌈학생 ${n}명 ÷ ${p.mealTurns}회⌉ = ${seats}석 × 1.35㎡, 5㎡ 올림`,"좌석·가구와 이용 통로를 포함한 가정입니다. 배식 대기와 반납의 교차를 줄입니다.","meals"),
          room("receiving","급식","식재료 검수·저장실",45,1,6,"검수·건식·저온 저장 예비 45㎡","급식 차량에서 검수대로 연결하며 학생 출입과 분리합니다.","meals"),
          room("cooking","급식","전처리·조리실",Math.max(75,rounded(n*.15)),1,12,"학생 수 × 0.15㎡, 5㎡ 올림, 최소 75㎡의 초기 가정","전처리와 조리 구역을 나누고 장비·급배수·배기를 재산정합니다.","meals"),
          room("serve","급식","배식 카운터",25,1,5,"배식 장비·대기 예비 25㎡","식당 입구와 연결하고 배식 대기열을 피난 통로에서 분리합니다.","meals"),
          room("wash","급식","식기 반납·세척실",35,1,5,"반납·세척 예비 35㎡","오염 식기 반납과 청결 식기 보관·공급의 흐름을 엇갈리지 않게 봅니다.","meals"),
          room("gym","체육","실내 체육관",500,1,20,"생활체육 공간 예비 25 × 20m","수업 종목, 안전 여유, 층고와 방과 후 출입구를 확인합니다.","bb103 fire"),
          room("gymStore","체육","체육기구 창고",42,1,6,"예비 6 × 7m","운동 중 돌출되지 않게 하고 대형 이동식 장비의 문 폭을 확인합니다.","bb103")
        ];
      },
      placements:[["class",0,0],["class",7,0],["class",14,0],["music",29,0],["musicPrep",29,13.5],["artPrep",29,18],["art",29,22.5]]
    },
    culture:{
      label:"문화시설",title:()=>"전시·소공연 복합문화시설",
      fields:[field("visitors","전시장 동시 관람객",120,10,1500,"명"),field("seats","소공연장 객석",150,20,1000,"석"),
        field("workshop","창작실당 정원",20,4,80,"명")],
      description:"전시·공연·교육이 공용 로비를 공유하는 모델입니다. 작품 반입과 공연자 동선은 관람객 동선에서 분리합니다.",
      sources:["museum","collections","auditorium","performanceLaw","access","fire"],
      zones:["관람객 · 광장 → 안내 로비 → 전시·객석·교육실","작품 · 하역 → 검수·개포장 → 수장·전시 준비 → 전시실",
        "공연자·장비 · 별도 출입 → 분장·대기 → 무대 / 장비 하역 → 무대창고"],
      rules:[near("lobby","gallery",12,"안내 로비에서 전시 입구의 위치를 바로 인지할 수 있게 합니다."),
        near("dock","receiving",5,"하역·검수 사이 이동경로의 치수와 보안을 확인합니다."),
        near("receiving","store",8,"검수·전시 준비·수장 사이에 통제 가능한 작품 동선을 둡니다."),
        near("stage","dressing",6,"분장실은 관객 구역으로 나오지 않고 무대로 접근할 수 있게 둡니다."),
        near("stage","seating",3,"객석과 무대 관계는 공연 형식, 시선과 접근성으로 검토합니다."),
        separate("gallery","stage",6,"공연 소음과 진동이 전시·수장 영역으로 전달되는 경로를 줄입니다.")],
      checks:["작품 최대 포장 규격, 화물문·엘리베이터·모서리 회전 공간, 수장고 환경 제어를 확인합니다.",
        "공연장 좌석 배열, 무대 유형, 시선·음향·휠체어 관람석 및 객석 피난을 별도로 검토합니다.",
        "공연장 등록 대상과 무대기계 구성에 맞춰 설계검토·등록 전 안전검사의 적용 조건을 확인합니다.",
        "전시·교육 공간의 야간 독립 운영과 매표·대기·관람 동선의 충돌을 확인합니다.",...sharedChecks],
      rooms(p){return [
        room("gallery","전시","상설전시실",rounded(p.visitors*3),1,12,`동시 관람객 ${p.visitors}명 × 3㎡, 5㎡ 올림`,"전시물·벽면 이격과 관람 회전을 포함한 예비 배정입니다. 전시 연출 시 다시 산정합니다.","museum"),
        room("specialGallery","전시","기획전시실",Math.max(80,rounded(p.visitors)),1,10,"동시 관람객 × 1㎡, 5㎡ 올림, 최소 80㎡의 가정","독립 운영과 가변 벽체, 반입 차량 없이 작품 이동이 가능한 경로를 확보합니다.","museum"),
        room("seating","공연","소공연장 객석",rounded(p.seats*1.2),1,15,`객석 ${p.seats}석 × 1.2㎡, 5㎡ 올림`,"의자와 내부 통로 예비치입니다. 휠체어 관람석, 단차, 통로 및 피난은 좌석 배치도로 검토합니다.","auditorium access fire"),
        room("stage","공연","무대",Math.max(60,rounded(p.seats*.4)),1,10,"객석 수 × 0.4㎡, 5㎡ 올림, 최소 60㎡의 가정","공연 장르와 반입, 날개 공간, 무대기계 배치와 안전검사 적용 조건을 확인합니다.","auditorium performanceLaw"),
        room("dressing","공연","분장실",24,2,4,"거울·대기·수납 예비 24㎡ × 2실","관객 동선을 통과하지 않고 무대 측면으로 접근합니다.","auditorium"),
        room("control","공연","조정실",18,1,4,"음향·조명 운영 예비 18㎡","객석과 무대 시야, 배선, 환기를 검토합니다.","auditorium"),
        room("stageStore","공연","무대장비 창고",36,1,6,"장비 적치 예비 36㎡","무대와 하역 구간을 연결하고 운반 통로 폭을 확인합니다.","auditorium museum"),
        room("workshop","교육","창작실",rounded(p.workshop*3.2),3,8,`실당 ${p.workshop}명 × 3.2㎡, 5㎡ 올림 × 3실`,"작업대, 세척·건조, 재료 수납과 비상 세척 필요 여부를 확인합니다.","museum"),
        room("eduStore","교육","교육 준비·재료실",18,1,4,"준비·보관 예비 18㎡","창작실에 인접시키고 공용 로비에서 바라보이는 자재 적치를 줄입니다.","museum"),
        room("lobby","관람객 지원","안내 로비",Math.max(96,rounded((p.visitors+p.seats)*.4)),1,12,"동시 관람객과 객석 수 합 × 0.4㎡, 5㎡ 올림, 최소 96㎡의 가정","안내·대기·검표와 전시·객석 분기, 퇴장 흐름을 구분합니다.","museum auditorium"),
        room("publicToilet","관람객 지원","관람객 화장실군",44,1,6,"공연·전시 공용 예비 44㎡","공연 인터미션의 피크 수요와 편의화장실을 기구수 검토에 반영합니다.","access"),
        room("dock","작품·운영 지원","하역실",48,1,8,"차량 하역 완충 예비 6 × 8m","일반 출입과 차량 진입의 교차를 줄이고 최대 포장 규격에 맞춥니다.","museum"),
        room("receiving","작품·운영 지원","작품 검수·전시 준비실",42,1,6,"개포장·검수·작업대 예비 42㎡","작품 검수·상태기록과 포장재 분리를 확보합니다.","museum collections"),
        room("store","작품·운영 지원","수장고",60,1,6,"수장 랙·취급 통로의 예비 60㎡","소장품의 종류·크기, 환경 조건과 접근 권한으로 산정합니다.","museum collections"),
        room("office","작품·운영 지원","운영 사무실",30,1,5,"업무석·문서 예비 30㎡","관람객 접점과 통제 구역을 분리하고 운영 책임자의 접근을 고려합니다.","museum")
      ];},
      placements:[["gallery",0,0],["specialGallery",12,0],["seating",26,0],["stage",26,12],["workshop",0,31],["lobby",10,31]]
    },
    housing:{
      label:"공동주택", title:p=>`공동주택 ${p.households}세대 · ${p.unitArea}㎡형`,
      fields:[field("households","단지 전체 세대",150,1,3000,"세대"),{id:"unitArea",label:"대표 단위세대 목표",value:84,options:[59,84],unit:"㎡"}],
      description:"대표 단위세대 한 세대와 동 공용공간, 단지 주민공동시설을 별도 범위로 계산합니다.",
      sources:["housingLaw","lh","access","fire"],
      zones:["주거 · 동 출입 → 공용 로비·코어 → 현관 → 거실·주방 → 침실","주민공동 · 보행 주동선 → 커뮤니티·경로당·돌봄 → 외부 놀이공간",
        "서비스 · 관리·폐기물 수거·택배와 보행·어린이 동선의 교차를 줄임"],
      rules:[near("living","kitchen",3,"거실·주방의 연속성과 환기·급배수 경로를 확인합니다."),
        near("bath","kitchen",6,"습식실을 묶어 배관 길이와 상하층 설비 정렬을 검토합니다."),
        near("lobby","core",3,"동 출입 로비가 무단차로 승강기 홀과 이어지게 합니다."),
        near("senior","lobby",15,"경로당까지 보행 접근과 채광·주민 휴게 마당을 확인합니다."),
        separate("play","waste",5,"놀이터와 폐기물 수거차 동선을 분리하고 이격은 법령 원문과 배치도에서 검토합니다.")],
      checks:["세대 전용, 주거 공용, 부대·복리시설과 발코니 서비스 영역을 면적표에서 구분합니다.",
        "주민공동시설 총량의 ±25% 조례 조정, 예외·승인 조건 및 시설별 면적 기준을 확인합니다.",
        "어린이집과 주민 이용시설의 출입 보안, 차량 진입, 무단차 동선을 확인합니다.",...sharedChecks],
      references(p){
        const n=p.households, value=housingArea(n);
        return [{label:"국가 규정 주민공동시설 총량",value,formula:n<100?"100세대 미만에는 제1항 총량 산식 미적용":n<1000?`${n}세대 × 2.5㎡`:`500㎡ + (${n}세대 × 2㎡)`,
          comparisonScopes:["주민공동시설","실외"],
          text:"2026년 11월 7일 시행 조문 기준입니다. 시설별 전용 사용 면적 또는 실외 시설의 설치 부지가 대상입니다. 조례, 예외, 사업계획승인 조건과 시설별 법령을 함께 확인하세요.",source:"housingLaw"}];
      },
      rooms(p){
        const large=p.unitArea===84;
        const unit=(key,name,area,count,width,plan)=>room(key,"세대 내부",name,area,count,width,"대표 "+p.unitArea+"㎡형의 실별 배분 가정",plan,"lh","대표 세대");
        const legal=(key,name,area,min,width,plan,scope="주민공동시설")=>room(key,"주민공동시설",name,area,p.households>=min?1:0,width,
          `${min}세대 구간의 설치 검토 항목 · ${area}㎡는 설계 예비치`,plan,"housingLaw",scope);
        return [
          unit("living","거실",large?20:13,1,large?5:4,"외부 채광, 발코니 접속, 가구 배치 및 주방과의 연결을 확인합니다."),
          unit("kitchen","주방·식당",large?13:9,1,large?4:3,"조리·세척·저장 동선, 배기 및 다용도 공간 연결을 확인합니다."),
          unit("bedMain","안방",large?13:10,1,3.6,"개인 영역을 형성하고 거실·주방 소음에서 완충합니다."),
          unit("bed","침실",large?9:7.5,2,3,"채광과 가구 배치, 가구 사용 뒤 문 열림을 확인합니다."),
          unit("bath","욕실",4,large?2:1,2,"배관 샤프트·환기와 문 회전을 검토합니다."),
          unit("entry","현관",large?4:3,1,2,"신발 수납, 중문과 통행 폭, 피난 방향을 확인합니다."),
          unit("closet","세대 수납",large?3:2,1,1.5,"장 깊이와 접근을 고려하고 면적을 중복 합산하지 않습니다."),
          unit("passage","세대 내부 통로",large?5:3,1,1.2,"가구 이동, 방 문 열림과 통과를 고려합니다."),
          room("lobby","동 공용·관리","공용 로비",36,1,6,"예비 6 × 6m × 대표 주동 1개","비·바람 완충과 공동현관 보안을 고려합니다.","lh access","동 공용·관리"),
          room("core","동 공용·관리","승강기 홀·계단 코어",48,1,6,"대표 코어 예비 48㎡","승강기 수·계단 구성과 피난 구획은 동별 층수·세대로 재산정합니다.","lh access fire","동 공용·관리"),
          room("management","동 공용·관리","관리사무소·경비",45,1,6,"관리 운영자·방문 접점 예비 45㎡","차량·방문 출입 확인, 사무공간 접근과 주민 시설을 연결합니다.","lh","동 공용·관리"),
          room("waste","동 공용·관리","분리수거·서비스 공간",24,1,6,"예비 6 × 4m","집하차 회전, 환기·위생, 놀이·휴게 공간으로부터 분리합니다.","lh","동 공용·관리"),
          room("community","주민공동시설","주민 커뮤니티실",Math.max(54,rounded(p.households*.3)),1,9,"세대 수 × 0.3㎡, 5㎡ 올림, 최소 54㎡의 예비 가정","주민 회의·교육·활동을 담는 공용실이며 단지별 수요에 맞춥니다.","housingLaw","주민공동시설"),
          legal("senior","경로당",90,150,9,"채광, 공동취사, 위생시설과 부속정원을 함께 계획합니다."),
          legal("play","어린이놀이터",150,150,10,"보행 접근, 보호자 시야, 차량·주차장과의 이격 조건을 검토합니다.","실외"),
          legal("nursery","어린이집",120,300,10,"정원과 보육 관련 세부기준, 보호자 인계 동선을 검토합니다."),
          legal("fitness","주민운동시설",100,500,10,"기구 안전 여유, 소음·진동과 기계환기를 확인합니다."),
          legal("smallLibrary","작은도서관",70,500,7,"서가·좌석 영역과 적용 가능한 공공도서관 근접 예외를 확인합니다."),
          legal("careCenter","다함께돌봄센터",80,500,8,"돌봄 정원과 활동·휴식·안전관리 조건 및 예외를 검토합니다.")
        ];
      },
      placements:[["living",0,0],["kitchen",5,0],["bedMain",0,5.5],["bed",4,5.5],["bath",8,5.5],["entry",10.5,5.5],["lobby",0,12]]
    },
    office:{
      label:"업무시설",title:p=>`업무시설 · 업무석 ${p.desks}석`,
      fields:[field("desks","상시 사용 업무석",80,4,1200,"석"),field("visitors","동시 외부 방문객",12,1,250,"명")],
      description:"업무자리, 협업·집중·상담 및 운영 지원을 상시 사용 업무석과 방문 규모에 맞춰 산정하는 사무시설 모델입니다.",
      sources:["officeGuide","gsa","government","access","fire"],
      zones:["방문 · 로비·접수 → 접견실·외부 회의실, 내부 업무영역은 출입 통제",
        "직원 · 보안 출입 → 팀 업무석 ↔ 집중실·소회의실 → 라운지","서비스 · 코어 → 복합기·수납·통신·시설관리"],
      rules:[near("reception","meetingLarge",12,"방문 회의를 업무 좌석 안쪽을 통과하지 않고 진행할 수 있게 배치합니다."),
        near("workspace","meetingSmall",12,"팀 업무석에 가까운 협업실을 둡니다."),
        near("workspace","focus",12,"업무석에서 접근하기 쉬운 곳에 집중·화상 통화 공간을 둡니다."),
        separate("focus","lounge",5,"집중실과 활동 소음이 큰 라운지는 완충합니다."),
        separate("server","pantry",3,"IT실을 탕비의 습식·배수 구간과 이격하고 냉방·보안을 검토합니다.")],
      checks:["상시 업무석과 피크 출근 인원, 공유좌석 비율, 보안 구역을 맞춥니다.",
        "회의실 정원과 방음·음성 프라이버시, 화상회의 배선, 창가 조도·눈부심을 검토합니다.",
        "정부청사 사업이라면 해당 사업의 청사취득 및 배정면적기준을 별도로 적용합니다.",
        "통신실 장비 발열과 정비 접근, 탕비·위생공간의 설비, 코어·피난 동선을 확인합니다.",...sharedChecks],
      rooms(p){
        const teams=up(p.desks,40), desks=up(p.desks,teams), small=up(p.desks,14), focus=up(p.desks,20);
        return [
          room("workspace","업무","오픈 오피스",rounded(desks*6),teams,16,
            `${p.desks}석을 ${teams}개 팀 모듈로 분할 · 모듈당 최대 ${desks}석 × 6㎡, 5㎡ 올림`,
            "책상·수납과 팀 내부 이동을 포함한 예비치입니다. 층 공용 복도와 코어는 별도 검토합니다.","officeGuide gsa"),
          room("focus","업무","집중 업무실",8,focus,2.8,`20업무석당 1실 × 8㎡ · ${focus}실`,"1인 고집중·화상통화용으로 환기 및 음성 차단을 검토합니다.","officeGuide gsa"),
          room("quiet","업무","조용한 업무실",18,up(p.desks,80),4,"80업무석당 1실 × 18㎡","라운지·협업구역과 음향을 완충합니다.","gsa"),
          room("meetingLarge","회의","대회의실",36,up(p.desks,50),6,"50업무석당 1실 · 12석 × 3㎡","테이블·화상 장비와 회의석 접근공간을 봅니다.","officeGuide gsa"),
          room("meetingSmall","회의","소회의실",16,small,4,`14업무석당 1실 · 4석 × 4㎡ · ${small}실`,"짧은 그룹 협업을 위해 업무팀과 가깝게 둡니다.","officeGuide gsa"),
          room("reception","방문·공용","접수·외부 대기",Math.max(18,rounded(p.visitors*2)),1,5,
            `동시 방문 ${p.visitors}명 × 2㎡, 5㎡ 올림, 최소 18㎡`,"출입 통제 전 대기·안내와 방문 회의를 연결합니다.","officeGuide access"),
          room("lounge","방문·공용","라운지",Math.max(24,rounded(p.desks*.7)),1,8,"업무석 × 0.7㎡, 5㎡ 올림, 최소 24㎡","업무 외 휴게와 우연한 협업을 수용하고 집중 영역과 분리합니다.","officeGuide gsa"),
          room("pantry","직원·운영 지원","탕비실",16,teams,4,"팀 모듈당 1실 × 16㎡","급배수, 집기 접근과 라운지 서비스를 함께 고려합니다.","gsa"),
          room("storage","직원·운영 지원","자료실·복합기실",18,teams,4,"팀 모듈당 1실 × 18㎡","장비 소음·환기, 문서보관량과 접근 권한을 검토합니다.","officeGuide gsa"),
          room("server","직원·운영 지원","서버·통신실",16,1,4,"장비·랙·정비통로 예비 16㎡","장비 랙, 냉방, 통신 간선, 보안과 누수 가능성을 확인합니다.","officeGuide"),
          room("toilets","직원·운영 지원","위생시설군",32,teams,5,"모듈당 1군 × 예비 32㎡","법정 기구수, 편의시설과 층별 코어를 조정합니다.","access"),
          room("service","직원·운영 지원","시설관리·청소실",12,1,3,"청소·시설용품 예비 12㎡","청소용 싱크, 수납, 통풍 및 서비스 엘리베이터와의 접근을 봅니다.","officeGuide")
        ];
      },
      placements:[["workspace",0,0],["meetingLarge",18,0],["meetingSmall",24,0],["lounge",0,17],["server",10,17]]
    }
  };

  function normalize(type,values={}){
    const definition=Object.hasOwn(types,type)?types[type]:null;
    if(!definition)return null;
    return {type,values:Object.fromEntries(definition.fields.map(field=>{
      const value=values?.[field.id];
      const valid=field.options?field.options.includes(value):Number.isInteger(value)&&value>=field.min&&value<=field.max;
      return [field.id,valid?value:field.value];
    }))};
  }
  function resolve(type,values){
    const config=normalize(type,values);
    if(!config)return null;
    const definition=types[type];
    const rooms=definition.rooms(config.values).filter(item=>item.count>0);
    const totals=rooms.reduce((map,item)=>{
      map[item.scope]=(map[item.scope]||0)+item.area*item.count;
      return map;
    },{});
    return {config,definition,rooms,totals,references:definition.references?.(config.values)||[]};
  }
  function infer(project) {
    const title=project.title||"";
    if(/초등학교/.test(title))return "school";
    if(/문화시설|박물관|미술관|공연장/.test(title))return "culture";
    if(/공동주택|아파트/.test(title))return "housing";
    if(/업무시설|사무실|오피스/.test(title))return "office";
    const names=new Set(project.catalog.map(item=>item.name));
    if(names.has("일반교실") && (names.has("교사실")||names.has("특수학급 교실")))return "school";
    return "";
  }
  function match(item,model) {
    if(!model||!item)return null;
    const key=item.basisKey;
    const byKey=key&&item.basisType===model.config.type&&model.rooms.find(row=>row.key===key);
    if(byKey)return byKey;
    const direct=model.rooms.find(row=>row.name===item.name);
    if(direct)return direct;
    const aliases={culture:{"소공연장":"seating"},office:{"서버실":"server","자료실":"storage"}};
    return model.rooms.find(row=>row.key===aliases[model.config.type]?.[item.name])||null;
  }
  return {types,sources,normalize,resolve,infer,match,schoolArea,housingArea};
})();

if(typeof module!=="undefined" && module.exports)module.exports=programBasis;

