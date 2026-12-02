// ============================================================
// 한국 사이트 분석 8대 지도 허브 — 코어 & 모듈 1~4
// ============================================================

window.AppState = {
  activeTool: 'suncalc',
  city: { lat: 37.5759, lng: 126.9768, name: '서울 광화문' },
  maps: {},
  initialized: {},
  shadeApiKey: localStorage.getItem('shademap_api_key') || ''
};

const TOOL_META = {
  suncalc:   { title: '1. SunCalc — 한국 태양 궤적 및 일조 분석', source: 'suncalc.org', url: (c) => `https://www.suncalc.org/#/${c.lat.toFixed(4)},${c.lng.toFixed(4)},15/2026.06.21/12:00/1/3` },
  shademap:  { title: '2. ShadeMap — 한국 건물·지형 실시간 그림자', source: 'shademap.app', url: (c) => `https://shademap.app/@${c.lat.toFixed(4)},${c.lng.toFixed(4)},15z` },
  osm:       { title: '3. OpenStreetMap — 한국 도로망 & 도시 컨텍스트', source: 'openstreetmap.org', url: (c) => `https://www.openstreetmap.org/#map=15/${c.lat.toFixed(4)}/${c.lng.toFixed(4)}` },
  ventusky:  { title: '4. Ventusky — 한국 바람·기상 실시간 지도', source: 'ventusky.com', url: (c) => `https://www.ventusky.com/?p=${c.lat.toFixed(2)};${c.lng.toFixed(2)};7&l=wind-10m` },
  coastal:   { title: '5. Coastal Flood — 한국 해수면 상승·연안 침수 위험', source: 'coastal.climatecentral.org', url: (c) => `https://coastal.climatecentral.org/map/11/${c.lng.toFixed(4)}/${c.lat.toFixed(4)}/` },
  cadmapper: { title: '6. CadMapper — 한국 3D 건물·CAD(DXF/SVG) 추출기', source: 'cadmapper.com', url: () => `https://cadmapper.com/pro/home` },
  streetmix: { title: '7. Streetmix — 한국 가로 단면도 디자이너', source: 'streetmix.net', url: () => `https://streetmix.net/` },
  aino:      { title: '8. Aino AI — 한국 대지 입지·반경 종합 분석', source: 'aino.world', url: () => `https://aino.world/` }
};

// Overpass API 호출 유틸 (백업 미러 포함)
window.queryOverpass = async function(query) {
  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'
  ];
  let lastErr = null;
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Overpass API 응답 실패');
};

// 공통 유틸
window.formatHHMM = function(date) {
  if (!date || isNaN(date.getTime())) return '--:--';
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
};

window.todayISO = function() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

window.makeDateAtMinutes = function(isoDate, totalMinutes) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return new Date(y, m - 1, d, hh, mm, 0);
};

// 위경도에서 방위각(북=0, 시계방향 도) + 거리(m) 이동
window.destPoint = function(lat, lng, bearingDeg, distMeters) {
  const R = 6378137;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const dR = distMeters / R;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng));
  const lng2 = lng1 + Math.atan2(
    Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
    Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2)
  );
  return [(lat2 * 180) / Math.PI, (lng2 * 180) / Math.PI];
};

// ============================================================
// 1. SunCalc 모듈
// ============================================================
const SunCalcModule = {
  map: null,
  layerGroup: null,
  marker: null,
  timer: null,
  pos: { lat: 37.5759, lng: 126.9768 },

  init() {
    if (this.map) return;
    this.map = L.map('map-suncalc', { zoomControl: true }).setView([this.pos.lat, this.pos.lng], 15);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(this.map);

    this.layerGroup = L.layerGroup().addTo(this.map);
    this.marker = L.marker([this.pos.lat, this.pos.lng], { draggable: true }).addTo(this.map);

    this.marker.on('dragend', () => {
      const p = this.marker.getLatLng();
      this.pos = { lat: p.lat, lng: p.lng };
      this.render();
    });

    this.map.on('click', (e) => {
      this.pos = { lat: e.latlng.lat, lng: e.latlng.lng };
      this.marker.setLatLng([this.pos.lat, this.pos.lng]);
      this.render();
    });

    const dateEl = document.getElementById('sunDate');
    const sliderEl = document.getElementById('sunTimeSlider');
    const heightEl = document.getElementById('sunHeightSlider');
    dateEl.value = window.todayISO();

    dateEl.addEventListener('change', () => this.render());
    sliderEl.addEventListener('input', () => this.render());
    heightEl.addEventListener('input', () => this.render());

    document.getElementById('sunSummerBtn').addEventListener('click', () => {
      dateEl.value = `${new Date().getFullYear()}-06-21`;
      this.render();
    });
    document.getElementById('sunWinterBtn').addEventListener('click', () => {
      dateEl.value = `${new Date().getFullYear()}-12-21`;
      this.render();
    });

    const playBtn = document.getElementById('sunPlayBtn');
    playBtn.addEventListener('click', () => {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
        playBtn.textContent = '▶ 하루 재생';
        return;
      }
      playBtn.textContent = '⏸ 정지';
      this.timer = setInterval(() => {
        let v = Number(sliderEl.value) + 10;
        if (v > 1430) v = 300;
        sliderEl.value = v;
        this.render();
      }, 90);
    });

    this.render();
    window.AppState.maps.suncalc = this.map;
  },

  setCity(city) {
    this.pos = { lat: city.lat, lng: city.lng };
    if (this.map) {
      this.map.setView([city.lat, city.lng], 15);
      this.marker.setLatLng([city.lat, city.lng]);
      this.render();
    }
  },

  render() {
    const iso = document.getElementById('sunDate').value || window.todayISO();
    const mins = Number(document.getElementById('sunTimeSlider').value);
    const bldgH = Number(document.getElementById('sunHeightSlider').value);

    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    document.getElementById('sunTimeLabel').textContent = `${hh}:${mm}`;
    document.getElementById('sunHeightLabel').textContent = `${bldgH}m`;

    const date = window.makeDateAtMinutes(iso, mins);
    const { lat, lng } = this.pos;

    const times = SunCalc.getTimes(date, lat, lng);
    const pos = SunCalc.getPosition(date, lat, lng);

    // SunCalc azimuth: 남쪽=0, 서쪽=+, 동쪽=-  -> 북쪽=0 시계방향으로 변환: (az * 180/PI + 180) % 360
    const azDeg = ((pos.azimuth * 180) / Math.PI + 180 + 360) % 360;
    const altDeg = (pos.altitude * 180) / Math.PI;

    document.getElementById('mSunrise').textContent = window.formatHHMM(times.sunrise);
    document.getElementById('mNoon').textContent = window.formatHHMM(times.solarNoon);
    document.getElementById('mSunset').textContent = window.formatHHMM(times.sunset);
    document.getElementById('mAlt').textContent = `${altDeg.toFixed(1)}°`;
    document.getElementById('mAz').textContent = `${azDeg.toFixed(1)}°`;

    let shadowLen = 0;
    if (altDeg > 1) {
      shadowLen = bldgH / Math.tan(pos.altitude);
      document.getElementById('mShadow').textContent = `${Math.min(shadowLen, 999).toFixed(1)}m`;
    } else {
      document.getElementById('mShadow').textContent = '야간';
    }

    this.layerGroup.clearLayers();
    const radius = 380;

    // 컴퍼스 원
    L.circle([lat, lng], {
      radius,
      color: '#475569',
      weight: 1.5,
      dashArray: '5,5',
      fillColor: '#f8fafc',
      fillOpacity: 0.08
    }).addTo(this.layerGroup);

    // 하루 태양 궤적 호 (30분 간격)
    const arcPts = [];
    for (let m = 0; m < 1440; m += 15) {
      const d = window.makeDateAtMinutes(iso, m);
      const p = SunCalc.getPosition(d, lat, lng);
      if (p.altitude > 0) {
        const aDeg = ((p.azimuth * 180) / Math.PI + 180 + 360) % 360;
        const rScaled = radius * Math.cos(p.altitude);
        arcPts.push(window.destPoint(lat, lng, aDeg, Math.max(rScaled, 40)));
      }
    }
    if (arcPts.length > 1) {
      L.polyline(arcPts, { color: '#f59e0b', weight: 3, opacity: 0.85 }).addTo(this.layerGroup);
    }

    // 일출선
    if (times.sunrise && !isNaN(times.sunrise)) {
      const srPos = SunCalc.getPosition(times.sunrise, lat, lng);
      const srAz = ((srPos.azimuth * 180) / Math.PI + 180 + 360) % 360;
      const srEnd = window.destPoint(lat, lng, srAz, radius);
      L.polyline([[lat, lng], srEnd], { color: '#f59e0b', weight: 2.5, dashArray: '4,4' }).addTo(this.layerGroup);
    }

    // 일몰선
    if (times.sunset && !isNaN(times.sunset)) {
      const ssPos = SunCalc.getPosition(times.sunset, lat, lng);
      const ssAz = ((ssPos.azimuth * 180) / Math.PI + 180 + 360) % 360;
      const ssEnd = window.destPoint(lat, lng, ssAz, radius);
      L.polyline([[lat, lng], ssEnd], { color: '#ef4444', weight: 2.5, dashArray: '4,4' }).addTo(this.layerGroup);
    }

    // 현재 태양광선 & 그림자 벡터
    if (altDeg > 0) {
      const sunEnd = window.destPoint(lat, lng, azDeg, radius);
      L.polyline([[lat, lng], sunEnd], { color: '#eab308', weight: 4 }).addTo(this.layerGroup);
      L.circleMarker(sunEnd, { radius: 9, color: '#ca8a04', fillColor: '#fde047', fillOpacity: 1, weight: 2 })
        .bindTooltip(`태양 (${altDeg.toFixed(1)}°)`).addTo(this.layerGroup);

      // 반대 방향 그림자
      const shadowAz = (azDeg + 180) % 360;
      const clampedShadow = Math.min(shadowLen, 350);
      const shEnd = window.destPoint(lat, lng, shadowAz, clampedShadow);
      L.polyline([[lat, lng], shEnd], { color: '#0f172a', weight: 7, opacity: 0.65 })
        .bindTooltip(`그림자 ${shadowLen.toFixed(1)}m (건물 ${bldgH}m 기준)`).addTo(this.layerGroup);
    }
  }
};

// ============================================================
// 2. ShadeMap 모듈 (OSM 건물 그림자 + AWS Terrarium DEM 음영)
// ============================================================
const ShadeMapModule = {
  map: null,
  terrainLayer: null,
  buildingLayer: null,
  buildings: [],
  timer: null,

  init() {
    if (this.map) return;
    const c = window.AppState.city;
    this.map = L.map('map-shademap').setView([c.lat, c.lng], 16);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }).addTo(this.map);

    this.buildingLayer = L.layerGroup().addTo(this.map);
    this.terrainLayer = this.createHillshadeLayer();
    this.terrainLayer.addTo(this.map);

    const dateEl = document.getElementById('shadeDate');
    const sliderEl = document.getElementById('shadeTimeSlider');
    dateEl.value = window.todayISO();

    dateEl.addEventListener('change', () => this.renderShadows());
    sliderEl.addEventListener('input', () => this.renderShadows());
    document.getElementById('shadeBuildingsChk').addEventListener('change', () => this.renderShadows());
    document.getElementById('shadeTerrainChk').addEventListener('change', (e) => {
      if (e.target.checked) this.terrainLayer.addTo(this.map);
      else this.map.removeLayer(this.terrainLayer);
    });

    document.getElementById('shadeFetchBtn').addEventListener('click', () => this.fetchBuildings());

    const playBtn = document.getElementById('shadePlayBtn');
    playBtn.addEventListener('click', () => {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
        playBtn.textContent = '▶ 그림자 이동';
        return;
      }
      playBtn.textContent = '⏸ 정지';
      this.timer = setInterval(() => {
        let v = Number(sliderEl.value) + 15;
        if (v > 1200) v = 360;
        sliderEl.value = v;
        this.renderShadows();
      }, 140);
    });

    window.AppState.maps.shademap = this.map;
    this.fetchBuildings();
  },

  createHillshadeLayer() {
    const Hillshade = L.GridLayer.extend({
      createTile: function(coords, done) {
        const tile = document.createElement('canvas');
        const size = this.getTileSize();
        tile.width = size.x;
        tile.height = size.y;
        const ctx = tile.getContext('2d');
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${coords.z}/${coords.x}/${coords.y}.png`;
        img.onload = () => {
          const tmp = document.createElement('canvas');
          tmp.width = size.x;
          tmp.height = size.y;
          const tctx = tmp.getContext('2d');
          tctx.drawImage(img, 0, 0, size.x, size.y);
          const src = tctx.getImageData(0, 0, size.x, size.y).data;
          const out = ctx.createImageData(size.x, size.y);
          const elev = new Float32Array(size.x * size.y);
          for (let i = 0; i < elev.length; i++) {
            const p = i * 4;
            elev[i] = (src[p] * 256 + src[p + 1] + src[p + 2] / 256) - 32768;
          }
          // 간이 지형 음영 (북서/태양 방향 대비)
          for (let y = 1; y < size.y - 1; y++) {
            for (let x = 1; x < size.x - 1; x++) {
              const idx = y * size.x + x;
              const dzdx = (elev[idx + 1] - elev[idx - 1]) * 0.25;
              const dzdy = (elev[idx + size.x] - elev[idx - size.x]) * 0.25;
              const shade = Math.max(0, Math.min(255, 128 - (dzdx * 22 + dzdy * 22)));
              const p = idx * 4;
              if (shade < 118) {
                out.data[p] = 15;
                out.data[p + 1] = 23;
                out.data[p + 2] = 42;
                out.data[p + 3] = Math.min(95, (118 - shade) * 1.4);
              }
            }
          }
          ctx.putImageData(out, 0, 0);
          done(null, tile);
        };
        img.onerror = () => done(null, tile);
        return tile;
      }
    });
    return new Hillshade({ opacity: 0.75, maxNativeZoom: 15, maxZoom: 19 });
  },

  setCity(city) {
    if (this.map) {
      this.map.setView([city.lat, city.lng], 16);
      this.fetchBuildings();
    }
  },

  async fetchBuildings() {
    const status = document.getElementById('shadeStatus');
    const b = this.map.getBounds();
    // 너무 넓은 영역이면 중심 기준 350m 박스만 조회
    const c = this.map.getCenter();
    const dLat = Math.min((b.getNorth() - b.getSouth()) / 2, 0.0028);
    const dLng = Math.min((b.getEast() - b.getWest()) / 2, 0.0034);
    const bbox = `${(c.lat - dLat).toFixed(5)},${(c.lng - dLng).toFixed(5)},${(c.lat + dLat).toFixed(5)},${(c.lng + dLng).toFixed(5)}`;

    status.textContent = '⏳ OpenStreetMap에서 현재 한국 구역 건물 폴리곤과 높이를 불러오는 중...';
    const q = `[out:json][timeout:20];(way["building"](${bbox}););out body;>;out skel qt;`;
    try {
      const data = await window.queryOverpass(q);
      const nodes = {};
      data.elements.forEach((el) => {
        if (el.type === 'node') nodes[el.id] = [el.lat, el.lon];
      });
      this.buildings = data.elements
        .filter((el) => el.type === 'way' && el.nodes && el.nodes.length >= 3)
        .map((way) => {
          const coords = way.nodes.map((id) => nodes[id]).filter(Boolean);
          const tags = way.tags || {};
          let height = parseFloat(tags.height);
          if (isNaN(height)) {
            const levels = parseFloat(tags['building:levels']);
            height = !isNaN(levels) ? levels * 3.3 : 12;
          }
          return { coords, height: Math.max(4, Math.min(height, 250)), name: tags.name || '건물' };
        })
        .filter((b) => b.coords.length >= 3);

      status.textContent = `✅ 건물 ${this.buildings.length}개 로드 완료! 시간 슬라이더를 움직여 그림자 변화를 확인하세요.`;
      this.renderShadows();
    } catch (e) {
      status.textContent = `⚠️ 건물 데이터 조회 지연 (${e.message}). 잠시 후 '다시 불러오기'를 눌러주세요.`;
    }
  },

  renderShadows() {
    const iso = document.getElementById('shadeDate').value || window.todayISO();
    const mins = Number(document.getElementById('shadeTimeSlider').value);
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    document.getElementById('shadeTimeLabel').textContent = `${hh}:${mm}`;

    this.buildingLayer.clearLayers();
    if (!document.getElementById('shadeBuildingsChk').checked) return;

    const c = this.map.getCenter();
    const date = window.makeDateAtMinutes(iso, mins);
    const pos = SunCalc.getPosition(date, c.lat, c.lng);
    const azDeg = ((pos.azimuth * 180) / Math.PI + 180 + 360) % 360;
    const shadowAz = (azDeg + 180) % 360;
    const altRad = pos.altitude;

    this.buildings.forEach((b) => {
      // 그림자 투영 폴리곤 (낮 시간대일 때만)
      if (altRad > 0.04) {
        const len = Math.min(b.height / Math.tan(altRad), 140);
        const shifted = b.coords.map(([lat, lng]) => window.destPoint(lat, lng, shadowAz, len));
        // 각 변을 연결해 그림자 스윕 폴리곤 생성
        for (let i = 0; i < b.coords.length - 1; i++) {
          const quad = [b.coords[i], b.coords[i + 1], shifted[i + 1], shifted[i]];
          L.polygon(quad, {
            stroke: false,
            fillColor: '#0f172a',
            fillOpacity: 0.34,
            interactive: false
          }).addTo(this.buildingLayer);
        }
        L.polygon(shifted, {
          stroke: false,
          fillColor: '#0f172a',
          fillOpacity: 0.34,
          interactive: false
        }).addTo(this.buildingLayer);
      }

      // 건물 풋프린트
      L.polygon(b.coords, {
        color: '#334155',
        weight: 1,
        fillColor: '#cbd5e1',
        fillOpacity: 0.85
      })
        .bindPopup(`<strong>${b.name}</strong><br/>추정 높이: ${b.height.toFixed(1)}m`)
        .addTo(this.buildingLayer);
    });
  }
};

// ============================================================
// 3. OpenStreetMap 모듈
// ============================================================
const OsmModule = {
  map: null,
  baseLayers: {},
  currentBase: null,
  roadLayer: null,
  greenLayer: null,
  transitLayer: null,

  init() {
    if (this.map) return;
    const c = window.AppState.city;
    this.map = L.map('map-osm').setView([c.lat, c.lng], 15);

    this.baseLayers = {
      osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap', maxZoom: 19 }),
      esriStreet: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { attribution: '&copy; Esri', maxZoom: 19 }),
      esriGray: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { attribution: '&copy; Esri', maxZoom: 16 }),
      esriSat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: '&copy; Esri', maxZoom: 19 }),
      topo: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenTopoMap', maxZoom: 17 })
    };

    this.currentBase = this.baseLayers.osm.addTo(this.map);
    this.roadLayer = L.layerGroup().addTo(this.map);
    this.greenLayer = L.layerGroup().addTo(this.map);
    this.transitLayer = L.layerGroup().addTo(this.map);

    document.getElementById('osmBaseSelect').addEventListener('change', (e) => {
      if (this.currentBase) this.map.removeLayer(this.currentBase);
      this.currentBase = this.baseLayers[e.target.value].addTo(this.map);
    });

    document.getElementById('osmRoadsChk').addEventListener('change', (e) => {
      e.target.checked ? this.roadLayer.addTo(this.map) : this.map.removeLayer(this.roadLayer);
    });
    document.getElementById('osmGreenChk').addEventListener('change', (e) => {
      e.target.checked ? this.greenLayer.addTo(this.map) : this.map.removeLayer(this.greenLayer);
    });
    document.getElementById('osmTransitChk').addEventListener('change', (e) => {
      e.target.checked ? this.transitLayer.addTo(this.map) : this.map.removeLayer(this.transitLayer);
    });

    document.getElementById('osmLoadContextBtn').addEventListener('click', () => this.loadContext());
    window.AppState.maps.osm = this.map;
  },

  setCity(city) {
    if (this.map) this.map.setView([city.lat, city.lng], 15);
  },

  async loadContext() {
    const status = document.getElementById('osmStatus');
    const c = this.map.getCenter();
    const bbox = `${(c.lat - 0.0045).toFixed(5)},${(c.lng - 0.0055).toFixed(5)},${(c.lat + 0.0045).toFixed(5)},${(c.lng + 0.0055).toFixed(5)}`;
    status.textContent = '⏳ 현재 화면의 도로망, 녹지, 대중교통 벡터를 추출하는 중...';

    const q = `[out:json][timeout:25];(
      way["highway"~"primary|secondary|tertiary|residential|pedestrian"](${bbox});
      way["leisure"="park"](${bbox});
      way["landuse"~"grass|forest|recreation_ground"](${bbox});
      node["highway"="bus_stop"](${bbox});
      node["railway"="station"](${bbox});
      node["station"="subway"](${bbox});
    );out body;>;out skel qt;`;

    try {
      const data = await window.queryOverpass(q);
      const nodes = {};
      data.elements.forEach((el) => { if (el.type === 'node') nodes[el.id] = [el.lat, el.lon]; });

      this.roadLayer.clearLayers();
      this.greenLayer.clearLayers();
      this.transitLayer.clearLayers();

      let rCnt = 0, gCnt = 0, tCnt = 0;

      data.elements.forEach((el) => {
        const tags = el.tags || {};
        if (el.type === 'way' && el.nodes) {
          const pts = el.nodes.map((id) => nodes[id]).filter(Boolean);
          if (pts.length < 2) return;
          if (tags.highway) {
            const isMajor = ['primary', 'secondary'].includes(tags.highway);
            L.polyline(pts, {
              color: isMajor ? '#ef4444' : '#3b82f6',
              weight: isMajor ? 4 : 2,
              opacity: 0.8
            }).bindPopup(`<strong>${tags.name || '도로'}</strong><br/>분류: ${tags.highway}`).addTo(this.roadLayer);
            rCnt++;
          } else if (tags.leisure === 'park' || tags.landuse) {
            L.polygon(pts, {
              color: '#16a34a',
              weight: 1.5,
              fillColor: '#22c55e',
              fillOpacity: 0.35
            }).bindPopup(`<strong>${tags.name || '공원/녹지'}</strong>`).addTo(this.greenLayer);
            gCnt++;
          }
        } else if (el.type === 'node' && (tags.highway === 'bus_stop' || tags.railway === 'station' || tags.station === 'subway')) {
          const isSubway = tags.railway === 'station' || tags.station === 'subway';
          L.circleMarker([el.lat, el.lon], {
            radius: isSubway ? 7 : 4,
            color: '#fff',
            weight: 1.5,
            fillColor: isSubway ? '#7c3aed' : '#0284c7',
            fillOpacity: 0.95
          }).bindPopup(`<strong>${tags.name || (isSubway ? '지하철역' : '버스정류장')}</strong>`).addTo(this.transitLayer);
          tCnt++;
        }
      });

      document.getElementById('osmRoadCount').textContent = rCnt;
      document.getElementById('osmGreenCount').textContent = gCnt;
      document.getElementById('osmTransitCount').textContent = tCnt;
      status.textContent = `✅ 추출 완료! 도로 ${rCnt}개, 녹지 ${gCnt}개, 대중교통 ${tCnt}개`;
    } catch (e) {
      status.textContent = `⚠️ Overpass 조회 실패 (${e.message}). 잠시 후 다시 시도해주세요.`;
    }
  }
};

// ============================================================
// 4. Ventusky 모듈 (공식 무료 Embed + Open-Meteo 실시간 한국 기상)
// ============================================================
const VentuskyModule = {
  currentLayer: 'wind-10m',
  currentPos: '36.35;127.85;7',

  init() {
    document.querySelectorAll('#ventuskyLayers button').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#ventuskyLayers button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.currentLayer = btn.dataset.layer;
        this.updateFrame();
      });
    });

    document.querySelectorAll('.v-region').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.currentPos = btn.dataset.p;
        this.updateFrame();
      });
    });

    this.updateFrame();
    this.fetchLiveWeather(window.AppState.city);
  },

  updateFrame() {
    const frame = document.getElementById('ventuskyFrame');
    frame.src = `https://embed.ventusky.com/?p=${this.currentPos}&l=${this.currentLayer}&w=soft`;
  },

  setCity(city) {
    this.currentPos = `${city.lat.toFixed(2)};${city.lng.toFixed(2)};9`;
    this.updateFrame();
    this.fetchLiveWeather(city);
  },

  async fetchLiveWeather(city) {
    document.getElementById('wCityName').textContent = city.name;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lng}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`;
      const res = await fetch(url);
      const data = await res.json();
      const cur = data.current;
      document.getElementById('wTemp').textContent = `${cur.temperature_2m}°C`;
      document.getElementById('wWind').textContent = `${cur.wind_speed_10m} m/s`;
      document.getElementById('wDir').textContent = `${cur.wind_direction_10m}°`;
      document.getElementById('wHum').textContent = `${cur.relative_humidity_2m}%`;
    } catch {
      document.getElementById('wTemp').textContent = '조회오류';
    }
  }
};

window.Modules = {
  suncalc: SunCalcModule,
  shademap: ShadeMapModule,
  osm: OsmModule,
  ventusky: VentuskyModule
};

// ============================================================
// 메인 네비게이션 및 초기화
// ============================================================
function switchTool(toolId) {
  window.AppState.activeTool = toolId;

  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.tool === toolId);
  });
  document.querySelectorAll('.tool-panel').forEach((el) => {
    el.classList.toggle('active', el.id === `panel-${toolId}`);
  });

  const meta = TOOL_META[toolId];
  document.getElementById('toolTitle').textContent = meta.title;
  document.getElementById('toolSource').textContent = meta.source;
  document.getElementById('externalSiteLink').href = meta.url(window.AppState.city);

  const mod = window.Modules[toolId];
  if (mod && !window.AppState.initialized[toolId]) {
    mod.init();
    window.AppState.initialized[toolId] = true;
  }

  // Leaflet 컨테이너 크기 재계산
  setTimeout(() => {
    const m = window.AppState.maps[toolId];
    if (m) m.invalidateSize();
  }, 60);
}

document.addEventListener('DOMContentLoaded', () => {
  // 사이드바 탭 전환
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTool(btn.dataset.tool));
  });

  // 한국 거점 도시 프리셋
  document.querySelectorAll('#cityPresets .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#cityPresets .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      const city = {
        lat: parseFloat(chip.dataset.lat),
        lng: parseFloat(chip.dataset.lng),
        name: chip.dataset.name
      };
      window.AppState.city = city;
      const meta = TOOL_META[window.AppState.activeTool];
      document.getElementById('externalSiteLink').href = meta.url(city);

      const mod = window.Modules[window.AppState.activeTool];
      if (mod && mod.setCity) mod.setCity(city);
    });
  });

  // API 키 모달
  const modal = document.getElementById('apiModal');
  const keyInput = document.getElementById('shadeApiKeyInput');
  keyInput.value = window.AppState.shadeApiKey;

  document.getElementById('openApiStatusBtn').addEventListener('click', () => modal.classList.remove('hidden'));
  document.getElementById('closeApiModal').addEventListener('click', () => modal.classList.add('hidden'));
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.add('hidden'); });
  document.getElementById('saveApiKeyBtn').addEventListener('click', () => {
    const val = keyInput.value.trim();
    localStorage.setItem('shademap_api_key', val);
    window.AppState.shadeApiKey = val;
    alert(val ? 'ShadeMap API 키가 저장되었습니다.' : 'API 키가 초기화되었습니다. 내장 무료 엔진이 사용됩니다.');
    modal.classList.add('hidden');
  });

  // 기본 첫 도구(SunCalc) 시작
  switchTool('suncalc');
});
