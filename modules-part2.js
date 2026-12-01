// ============================================================
// 한국 사이트 분석 8대 지도 허브 — 모듈 5~8
// ============================================================

// ============================================================
// 5. Coastal Flood 모듈 (AWS Terrarium DEM 실시간 침수 시뮬레이션)
// ============================================================
const CoastalModule = {
  map: null,
  floodLayer: null,
  waterLevel: 2.0,

  init() {
    if (this.map) return;
    this.map = L.map('map-coastal').setView([37.45, 126.62], 11);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO | DEM: AWS Terrarium',
      maxZoom: 15
    }).addTo(this.map);

    this.floodLayer = this.createFloodLayer().addTo(this.map);

    const slider = document.getElementById('floodLevelSlider');
    slider.addEventListener('input', () => {
      this.waterLevel = parseFloat(slider.value);
      document.getElementById('floodLevelLabel').textContent = `+${this.waterLevel.toFixed(1)} m`;
      this.floodLayer.redraw();
    });

    document.querySelectorAll('.flood-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.waterLevel = parseFloat(btn.dataset.m);
        slider.value = this.waterLevel;
        document.getElementById('floodLevelLabel').textContent = `+${this.waterLevel.toFixed(1)} m`;
        this.floodLayer.redraw();
      });
    });

    document.querySelectorAll('.coastal-spot').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.map.setView([parseFloat(btn.dataset.lat), parseFloat(btn.dataset.lng)], parseInt(btn.dataset.z, 10));
      });
    });

    this.map.on('click', (e) => this.inspectElevation(e.latlng));
    window.AppState.maps.coastal = this.map;
  },

  createFloodLayer() {
    const self = this;
    const FloodGrid = L.GridLayer.extend({
      createTile: function(coords, done) {
        const tile = document.createElement('canvas');
        const size = this.getTileSize();
        tile.width = size.x;
        tile.height = size.y;
        const ctx = tile.getContext('2d');

        const img = new Image();
        img.crossOrigin = 'anonymous';
        const z = Math.min(coords.z, 14);
        img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${coords.x}/${coords.y}.png`;
        img.onload = () => {
          const tmp = document.createElement('canvas');
          tmp.width = size.x;
          tmp.height = size.y;
          const tctx = tmp.getContext('2d');
          tctx.drawImage(img, 0, 0, size.x, size.y);
          const src = tctx.getImageData(0, 0, size.x, size.y).data;
          const out = ctx.createImageData(size.x, size.y);
          const wl = self.waterLevel;

          for (let i = 0; i < src.length; i += 4) {
            const elev = (src[i] * 256 + src[i + 1] + src[i + 2] / 256) - 32768;
            // 육지 중 해수면(0.05m 이상) ~ 상승 수위 이하 구간을 침수 위험 구역으로 표시
            if (elev >= 0.05 && elev <= wl) {
              out.data[i] = 220;
              out.data[i + 1] = 38;
              out.data[i + 2] = 38;
              out.data[i + 3] = 180;
            } else if (elev > wl && elev <= wl + 1.0) {
              out.data[i] = 249;
              out.data[i + 1] = 115;
              out.data[i + 2] = 22;
              out.data[i + 3] = 115;
            }
          }
          ctx.putImageData(out, 0, 0);
          done(null, tile);
        };
        img.onerror = () => done(null, tile);
        return tile;
      }
    });
    return new FloodGrid({ opacity: 0.82 });
  },

  async inspectElevation(latlng) {
    const status = document.getElementById('coastalStatus');
    status.textContent = '⏳ 선택한 지점의 해발고도를 조회하는 중...';
    try {
      const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${latlng.lat.toFixed(5)}&longitude=${latlng.lng.toFixed(5)}`);
      const data = await res.json();
      const elev = data.elevation && data.elevation[0];
      if (elev === undefined) throw new Error('고도 데이터 없음');
      const risk = elev <= this.waterLevel
        ? '🔴 고위험 (침수 예상 구역)'
        : elev <= this.waterLevel + 1.0
          ? '🟠 경계 (침수 인접 구역)'
          : '🟢 안전 (상승 수위 이상)';
      status.innerHTML = `<strong>좌표:</strong> ${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}<br/><strong>해발고도:</strong> ${elev.toFixed(1)}m · <strong>판정(+${this.waterLevel.toFixed(1)}m):</strong> ${risk}`;
      L.popup().setLatLng(latlng).setContent(`해발고도 <b>${elev.toFixed(1)}m</b><br/>${risk}`).openOn(this.map);
    } catch {
      status.textContent = '⚠️ 고도 조회에 실패했습니다. 다시 클릭해주세요.';
    }
  },

  setCity(city) {
    if (this.map) this.map.setView([city.lat, city.lng], 11);
  }
};

// ============================================================
// 6. CadMapper 모듈 (OSM 3D 건물·도로 추출 + DXF/SVG/GeoJSON 다운로드)
// ============================================================
const CadMapperModule = {
  map: null,
  boxRect: null,
  center: { lat: 37.5759, lng: 126.9768 },
  sizeMeters: 400,
  extracted: null,

  init() {
    if (this.map) return;
    this.center = { lat: window.AppState.city.lat, lng: window.AppState.city.lng };
    this.map = L.map('map-cadmapper').setView([this.center.lat, this.center.lng], 15);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19
    }).addTo(this.map);

    this.drawSelectionBox();

    this.map.on('click', (e) => {
      this.center = { lat: e.latlng.lat, lng: e.latlng.lng };
      this.drawSelectionBox();
    });

    const slider = document.getElementById('cadSizeSlider');
    slider.addEventListener('input', () => {
      this.sizeMeters = Number(slider.value);
      document.getElementById('cadSizeLabel').textContent = `${this.sizeMeters}m × ${this.sizeMeters}m`;
      this.drawSelectionBox();
    });

    document.getElementById('cadFetchBtn').addEventListener('click', () => this.fetchSiteData());
    document.getElementById('cadDownloadDxf').addEventListener('click', () => this.downloadDXF());
    document.getElementById('cadDownloadSvg').addEventListener('click', () => this.downloadSVG());
    document.getElementById('cadDownloadGeo').addEventListener('click', () => this.downloadGeoJSON());

    window.AppState.maps.cadmapper = this.map;
  },

  getBoundsCoords() {
    const half = this.sizeMeters / 2;
    const dLat = half / 111320;
    const dLng = half / (111320 * Math.cos((this.center.lat * Math.PI) / 180));
    return {
      south: this.center.lat - dLat,
      north: this.center.lat + dLat,
      west: this.center.lng - dLng,
      east: this.center.lng + dLng
    };
  },

  drawSelectionBox() {
    if (this.boxRect) this.map.removeLayer(this.boxRect);
    const b = this.getBoundsCoords();
    this.boxRect = L.rectangle([[b.south, b.west], [b.north, b.east]], {
      color: '#6366f1',
      weight: 2.5,
      fillColor: '#6366f1',
      fillOpacity: 0.14
    }).addTo(this.map);
  },

  setCity(city) {
    this.center = { lat: city.lat, lng: city.lng };
    if (this.map) {
      this.map.setView([city.lat, city.lng], 15);
      this.drawSelectionBox();
    }
  },

  async fetchSiteData() {
    const status = document.getElementById('cadStatus');
    const b = this.getBoundsCoords();
    const bbox = `${b.south.toFixed(5)},${b.west.toFixed(5)},${b.north.toFixed(5)},${b.east.toFixed(5)}`;
    status.textContent = '⏳ 선택 영역의 건물 3D 높이·도로망 데이터를 추출하는 중...';

    const q = `[out:json][timeout:25];(
      way["building"](${bbox});
      way["highway"](${bbox});
    );out body;>;out skel qt;`;

    try {
      const data = await window.queryOverpass(q);
      const nodes = {};
      data.elements.forEach((el) => { if (el.type === 'node') nodes[el.id] = [el.lat, el.lon]; });

      const buildings = [];
      const roads = [];

      const cosLat = Math.cos((this.center.lat * Math.PI) / 180);
      const toLocalXY = ([lat, lng]) => [
        (lng - this.center.lng) * 111320 * cosLat,
        (lat - this.center.lat) * 111320
      ];

      data.elements.forEach((el) => {
        if (el.type !== 'way' || !el.nodes) return;
        const raw = el.nodes.map((id) => nodes[id]).filter(Boolean);
        if (raw.length < 2) return;
        const xy = raw.map(toLocalXY);
        const tags = el.tags || {};

        if (tags.building && raw.length >= 3) {
          let h = parseFloat(tags.height);
          if (isNaN(h)) {
            const lv = parseFloat(tags['building:levels']);
            h = !isNaN(lv) ? lv * 3.3 : 12;
          }
          buildings.push({ xy, raw, height: Math.max(4, Math.min(h, 220)), name: tags.name || '' });
        } else if (tags.highway) {
          roads.push({ xy, raw, type: tags.highway });
        }
      });

      this.extracted = { buildings, roads, bounds: b };
      document.getElementById('cadStats').textContent = `건물 ${buildings.length} · 도로 ${roads.length}`;
      this.renderIsometricPreview();

      document.getElementById('cadDownloadDxf').disabled = false;
      document.getElementById('cadDownloadSvg').disabled = false;
      document.getElementById('cadDownloadGeo').disabled = false;
      status.textContent = `✅ 완료! 건물 ${buildings.length}개, 도로 ${roads.length}개 추출. DXF/SVG/GeoJSON 다운로드 가능합니다.`;
    } catch (e) {
      status.textContent = `⚠️ 추출 실패 (${e.message}). 영역을 줄이거나 잠시 후 다시 시도해주세요.`;
    }
  },

  renderIsometricPreview() {
    const canvas = document.getElementById('cadPreviewCanvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);

    if (!this.extracted) return;
    const scale = (W * 0.42) / (this.sizeMeters / 2);
    const iso = (x, y, z = 0) => [
      W / 2 + (x - y) * 0.72 * scale,
      H * 0.56 - (x + y) * 0.38 * scale - z * 0.9 * scale
    ];

    // 도로 그리기
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1;
    this.extracted.roads.forEach((r) => {
      ctx.beginPath();
      r.xy.forEach(([x, y], i) => {
        const [px, py] = iso(x, y, 0);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });

    // 건물 정렬 (멀리 있는 건물부터)
    const sorted = [...this.extracted.buildings].sort((a, b) => {
      const ay = a.xy[0][0] + a.xy[0][1];
      const by = b.xy[0][0] + b.xy[0][1];
      return by - ay;
    });

    sorted.forEach((b) => {
      const base = b.xy.map(([x, y]) => iso(x, y, 0));
      const top = b.xy.map(([x, y]) => iso(x, y, b.height));

      // 측면 벽
      ctx.fillStyle = '#4f46e5';
      ctx.strokeStyle = '#312e81';
      ctx.lineWidth = 0.6;
      for (let i = 0; i < base.length - 1; i++) {
        ctx.beginPath();
        ctx.moveTo(base[i][0], base[i][1]);
        ctx.lineTo(base[i + 1][0], base[i + 1][1]);
        ctx.lineTo(top[i + 1][0], top[i + 1][1]);
        ctx.lineTo(top[i][0], top[i][1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // 지붕
      ctx.fillStyle = '#c7d2fe';
      ctx.beginPath();
      top.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
  },

  triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },

  downloadDXF() {
    if (!this.extracted) return;
    const lines = ['0', 'SECTION', '2', 'ENTITIES'];
    const addPoly = (pts, layer, z = 0) => {
      for (let i = 0; i < pts.length - 1; i++) {
        lines.push('0', 'LINE', '8', layer,
          '10', pts[i][0].toFixed(3), '20', pts[i][1].toFixed(3), '30', z.toFixed(3),
          '11', pts[i + 1][0].toFixed(3), '21', pts[i + 1][1].toFixed(3), '31', z.toFixed(3));
      }
    };
    this.extracted.roads.forEach((r) => addPoly(r.xy, 'ROADS', 0));
    this.extracted.buildings.forEach((b) => {
      addPoly(b.xy, 'BUILDINGS_BASE', 0);
      addPoly(b.xy, 'BUILDINGS_ROOF', b.height);
    });
    lines.push('0', 'ENDSEC', '0', 'EOF');
    this.triggerDownload('korea-site-cadmapper.dxf', lines.join('\n'), 'application/dxf');
  },

  downloadSVG() {
    if (!this.extracted) return;
    const half = this.sizeMeters / 2;
    const S = 800;
    const mapX = (x) => ((x + half) / this.sizeMeters) * S;
    const mapY = (y) => S - ((y + half) / this.sizeMeters) * S;

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">`;
    svg += `<rect width="${S}" height="${S}" fill="#f8fafc"/>`;
    this.extracted.roads.forEach((r) => {
      const pts = r.xy.map(([x, y]) => `${mapX(x).toFixed(1)},${mapY(y).toFixed(1)}`).join(' ');
      svg += `<polyline points="${pts}" fill="none" stroke="#94a3b8" stroke-width="2"/>`;
    });
    this.extracted.buildings.forEach((b) => {
      const pts = b.xy.map(([x, y]) => `${mapX(x).toFixed(1)},${mapY(y).toFixed(1)}`).join(' ');
      svg += `<polygon points="${pts}" fill="#6366f1" fill-opacity="0.7" stroke="#312e81" stroke-width="1"/>`;
    });
    svg += '</svg>';
    this.triggerDownload('korea-site-cadmapper.svg', svg, 'image/svg+xml');
  },

  downloadGeoJSON() {
    if (!this.extracted) return;
    const features = [
      ...this.extracted.buildings.map((b) => ({
        type: 'Feature',
        properties: { kind: 'building', height: b.height, name: b.name },
        geometry: { type: 'Polygon', coordinates: [b.raw.map(([lat, lng]) => [lng, lat])] }
      })),
      ...this.extracted.roads.map((r) => ({
        type: 'Feature',
        properties: { kind: 'road', highway: r.type },
        geometry: { type: 'LineString', coordinates: r.raw.map(([lat, lng]) => [lng, lat]) }
      }))
    ];
    this.triggerDownload('korea-site-cadmapper.geojson', JSON.stringify({ type: 'FeatureCollection', features }, null, 2), 'application/geo+json');
  }
};

// ============================================================
// 7. Streetmix 모듈 (한국 가로 단면도 디자이너)
// ============================================================
const StreetmixModule = {
  catalog: {
    sidewalk: { label: '보도', icon: '🚶', color: '#e2e8f0', defaultW: 3.5, cap: 9000 },
    tree:     { label: '가로수/녹지', icon: '🌳', color: '#bbf7d0', defaultW: 1.5, cap: 0 },
    bike:     { label: '자전거도로', icon: '🚲', color: '#a7f3d0', defaultW: 2.0, cap: 6000 },
    bus:      { label: '버스전용차로', icon: '🚌', color: '#bfdbfe', defaultW: 3.5, cap: 12000 },
    car:      { label: '일반차로', icon: '🚗', color: '#cbd5e1', defaultW: 3.25, cap: 1800 },
    median:   { label: '중앙분리대', icon: '🌿', color: '#86efac', defaultW: 2.0, cap: 0 },
    parking:  { label: '노상주차', icon: '🅿️', color: '#fde68a', defaultW: 2.5, cap: 0 },
    tram:     { label: '트램/BRT', icon: '🚊', color: '#ddd6fe', defaultW: 3.5, cap: 15000 }
  },

  presets: {
    sejong: [
      { type: 'sidewalk', w: 5.0 }, { type: 'tree', w: 2.0 }, { type: 'bike', w: 2.0 },
      { type: 'bus', w: 3.5 }, { type: 'car', w: 3.25 }, { type: 'car', w: 3.25 },
      { type: 'median', w: 3.0 },
      { type: 'car', w: 3.25 }, { type: 'car', w: 3.25 }, { type: 'bus', w: 3.5 },
      { type: 'tree', w: 2.0 }, { type: 'sidewalk', w: 5.0 }
    ],
    teheran: [
      { type: 'sidewalk', w: 4.5 }, { type: 'tree', w: 1.5 },
      { type: 'bus', w: 3.5 }, { type: 'car', w: 3.25 }, { type: 'car', w: 3.25 }, { type: 'car', w: 3.25 },
      { type: 'median', w: 1.5 },
      { type: 'car', w: 3.25 }, { type: 'car', w: 3.25 }, { type: 'car', w: 3.25 }, { type: 'bus', w: 3.5 },
      { type: 'tree', w: 1.5 }, { type: 'sidewalk', w: 4.5 }
    ],
    yonsei: [
      { type: 'sidewalk', w: 5.0 }, { type: 'tree', w: 1.5 }, { type: 'bike', w: 2.0 },
      { type: 'bus', w: 3.5 }, { type: 'bus', w: 3.5 },
      { type: 'bike', w: 2.0 }, { type: 'tree', w: 1.5 }, { type: 'sidewalk', w: 5.0 }
    ],
    local: [
      { type: 'sidewalk', w: 2.5 }, { type: 'parking', w: 2.2 },
      { type: 'car', w: 3.0 }, { type: 'car', w: 3.0 },
      { type: 'tree', w: 1.2 }, { type: 'sidewalk', w: 2.5 }
    ]
  },

  segments: [],

  init() {
    this.segments = JSON.parse(JSON.stringify(this.presets.sejong));
    const palette = document.getElementById('smPalette');
    palette.innerHTML = '';
    Object.entries(this.catalog).forEach(([key, item]) => {
      const btn = document.createElement('button');
      btn.className = 'btn-sm';
      btn.textContent = `${item.icon} ${item.label}`;
      btn.addEventListener('click', () => {
        this.segments.push({ type: key, w: item.defaultW });
        this.render();
      });
      palette.appendChild(btn);
    });

    document.querySelectorAll('.sm-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.sm-preset').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.segments = JSON.parse(JSON.stringify(this.presets[btn.dataset.preset]));
        this.render();
      });
    });

    document.getElementById('smExportSvgBtn').addEventListener('click', () => {
      const svgEl = document.getElementById('streetmixSvg');
      const xml = new XMLSerializer().serializeToString(svgEl);
      CadMapperModule.triggerDownload('korea-streetmix-section.svg', xml, 'image/svg+xml');
    });

    this.render();
  },

  render() {
    const totalW = this.segments.reduce((s, x) => s + x.w, 0);
    const totalCap = this.segments.reduce((s, x) => s + (this.catalog[x.type]?.cap || 0), 0);
    document.getElementById('smTotalWidth').textContent = `${totalW.toFixed(2)} m`;
    document.getElementById('smCapacity').textContent = `${totalCap.toLocaleString()} 명/시`;

    // SVG 단면도 렌더링
    const svg = document.getElementById('streetmixSvg');
    const W = 1100, H = 420;
    const padX = 75;
    const usableW = W - padX * 2;
    const groundY = 300;
    const pxPerM = usableW / Math.max(totalW, 10);

    let html = `
      <defs>
        <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#dbeafe"/>
          <stop offset="100%" stop-color="#f8fafc"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${W}" height="${groundY}" fill="url(#skyGrad)"/>
      <rect x="0" y="${groundY}" width="${W}" height="${H - groundY}" fill="#334155"/>
      <!-- 좌우 건축물 파사드 -->
      <rect x="0" y="70" width="${padX}" height="${groundY - 70}" fill="#475569"/>
      <rect x="${W - padX}" y="95" width="${padX}" height="${groundY - 95}" fill="#64748b"/>
    `;
    // 창문
    for (let y = 90; y < groundY - 30; y += 34) {
      html += `<rect x="14" y="${y}" width="18" height="18" rx="2" fill="#bae6fd" opacity="0.75"/>`;
      html += `<rect x="42" y="${y}" width="18" height="18" rx="2" fill="#bae6fd" opacity="0.75"/>`;
      html += `<rect x="${W - 60}" y="${y + 20}" width="18" height="18" rx="2" fill="#e2e8f0" opacity="0.75"/>`;
      html += `<rect x="${W - 32}" y="${y + 20}" width="18" height="18" rx="2" fill="#e2e8f0" opacity="0.75"/>`;
    }

    let x = padX;
    this.segments.forEach((seg) => {
      const info = this.catalog[seg.type];
      const sw = seg.w * pxPerM;
      const isSidewalk = ['sidewalk', 'tree', 'median'].includes(seg.type);
      const roadTop = isSidewalk ? groundY - 10 : groundY;
      const roadFill = seg.type === 'bike' ? '#10b981' : seg.type === 'bus' ? '#2563eb' : isSidewalk ? '#cbd5e1' : '#475569';

      // 노면 / 보도 블록
      html += `<rect x="${x}" y="${roadTop}" width="${sw}" height="${isSidewalk ? 16 : 10}" fill="${roadFill}" stroke="#1e293b" stroke-width="0.6"/>`;

      // 아이콘/그래픽
      const cx = x + sw / 2;
      if (seg.type === 'tree' || seg.type === 'median') {
        html += `<rect x="${cx - 4}" y="${roadTop - 42}" width="8" height="42" fill="#78350f"/>`;
        html += `<circle cx="${cx}" cy="${roadTop - 62}" r="26" fill="#22c55e" opacity="0.92"/>`;
        html += `<circle cx="${cx - 12}" cy="${roadTop - 52}" r="18" fill="#16a34a" opacity="0.85"/>`;
      } else {
        html += `<text x="${cx}" y="${roadTop - 16}" text-anchor="middle" font-size="34">${info.icon}</text>`;
      }

      // 치수선 & 라벨
      html += `<line x1="${x}" y1="${groundY + 18}" x2="${x}" y2="${groundY + 75}" stroke="#94a3b8" stroke-dasharray="3,3"/>`;
      html += `<text x="${cx}" y="${groundY + 42}" text-anchor="middle" fill="#f8fafc" font-size="13" font-weight="700">${seg.w.toFixed(1)}m</text>`;
      html += `<text x="${cx}" y="${groundY + 62}" text-anchor="middle" fill="#cbd5e1" font-size="11">${info.label}</text>`;

      x += sw;
    });

    html += `<line x1="${x}" y1="${groundY + 18}" x2="${x}" y2="${groundY + 75}" stroke="#94a3b8" stroke-dasharray="3,3"/>`;
    html += `<text x="${W / 2}" y="${groundY + 98}" text-anchor="middle" fill="#93c5fd" font-size="13" font-weight="700">전체 도로폭 ${totalW.toFixed(2)}m (한국 도시가로 단면)</text>`;
    svg.innerHTML = html;

    // 하단 편집 카드 렌더링
    const list = document.getElementById('smSegmentList');
    list.innerHTML = '';
    this.segments.forEach((seg, idx) => {
      const info = this.catalog[seg.type];
      const card = document.createElement('div');
      card.className = 'seg-card';
      card.innerHTML = `
        <div class="seg-card-top">
          <span>${info.icon} ${info.label}</span>
          <button data-act="del" title="삭제" style="border:none;background:none;color:#ef4444;cursor:pointer;font-weight:700;">✕</button>
        </div>
        <div class="mono" style="text-align:center;font-weight:700;">${seg.w.toFixed(2)} m</div>
        <div class="seg-controls">
          <button data-act="minus">-0.5</button>
          <button data-act="plus">+0.5</button>
          <button data-act="left">◀</button>
          <button data-act="right">▶</button>
        </div>
      `;
      card.querySelector('[data-act="minus"]').onclick = () => { seg.w = Math.max(1.0, seg.w - 0.5); this.render(); };
      card.querySelector('[data-act="plus"]').onclick = () => { seg.w = Math.min(10.0, seg.w + 0.5); this.render(); };
      card.querySelector('[data-act="del"]').onclick = () => { if (this.segments.length > 2) { this.segments.splice(idx, 1); this.render(); } };
      card.querySelector('[data-act="left"]').onclick = () => {
        if (idx > 0) { [this.segments[idx - 1], this.segments[idx]] = [this.segments[idx], this.segments[idx - 1]]; this.render(); }
      };
      card.querySelector('[data-act="right"]').onclick = () => {
        if (idx < this.segments.length - 1) { [this.segments[idx + 1], this.segments[idx]] = [this.segments[idx], this.segments[idx + 1]]; this.render(); }
      };
      list.appendChild(card);
    });
  }
};

// ============================================================
// 8. Aino AI Site Analysis 모듈 (실시간 한국 반경 입지 분석)
// ============================================================
const AinoModule = {
  map: null,
  layerGroup: null,
  center: { lat: 37.5759, lng: 126.9768 },
  radius: 500,

  init() {
    if (this.map) return;
    this.center = { lat: window.AppState.city.lat, lng: window.AppState.city.lng };
    this.map = L.map('map-aino').setView([this.center.lat, this.center.lng], 15);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19
    }).addTo(this.map);

    this.layerGroup = L.layerGroup().addTo(this.map);
    this.drawSiteCircle();

    this.map.on('click', (e) => {
      this.center = { lat: e.latlng.lat, lng: e.latlng.lng };
      this.drawSiteCircle();
    });

    const slider = document.getElementById('ainoRadiusSlider');
    slider.addEventListener('input', () => {
      this.radius = Number(slider.value);
      document.getElementById('ainoRadiusLabel').textContent = `${this.radius} m`;
      this.drawSiteCircle();
    });

    document.getElementById('ainoAnalyzeBtn').addEventListener('click', () => this.analyze());
    window.AppState.maps.aino = this.map;
  },

  drawSiteCircle() {
    this.layerGroup.clearLayers();
    L.circle([this.center.lat, this.center.lng], {
      radius: this.radius,
      color: '#2563eb',
      weight: 2,
      fillColor: '#3b82f6',
      fillOpacity: 0.1
    }).addTo(this.layerGroup);
    L.circleMarker([this.center.lat, this.center.lng], {
      radius: 7,
      color: '#fff',
      weight: 2,
      fillColor: '#2563eb',
      fillOpacity: 1
    }).addTo(this.layerGroup);
  },

  setCity(city) {
    this.center = { lat: city.lat, lng: city.lng };
    if (this.map) {
      this.map.setView([city.lat, city.lng], 15);
      this.drawSiteCircle();
    }
  },

  async analyze() {
    const reportEl = document.getElementById('ainoReport');
    reportEl.textContent = '🤖 반경 내 대중교통·생활편의·녹지·건물 밀도를 스캔하는 중입니다...';

    const { lat, lng } = this.center;
    const r = this.radius;
    const q = `[out:json][timeout:25];(
      node(around:${r},${lat},${lng})["highway"="bus_stop"];
      node(around:${r},${lat},${lng})["railway"~"station|subway_entrance"];
      node(around:${r},${lat},${lng})["amenity"~"cafe|restaurant|hospital|clinic|pharmacy|school|bank|convenience"];
      way(around:${r},${lat},${lng})["leisure"="park"];
      way(around:${r},${lat},${lng})["building"];
    );out center;`;

    try {
      const data = await window.queryOverpass(q);
      this.drawSiteCircle();

      let transit = 0, amenity = 0, green = 0, building = 0;

      data.elements.forEach((el) => {
        const t = el.tags || {};
        const pLat = el.lat || (el.center && el.center.lat);
        const pLon = el.lon || (el.center && el.center.lon);

        if (t.highway === 'bus_stop' || t.railway) {
          transit++;
          if (pLat) L.circleMarker([pLat, pLon], { radius: 5, color: '#fff', weight: 1, fillColor: '#7c3aed', fillOpacity: 0.9 })
            .bindPopup(`🚇 교통: ${t.name || '정류장/역'}`).addTo(this.layerGroup);
        } else if (t.amenity) {
          amenity++;
          if (pLat && amenity <= 80) L.circleMarker([pLat, pLon], { radius: 4, color: '#fff', weight: 1, fillColor: '#f59e0b', fillOpacity: 0.85 })
            .bindPopup(`☕ 편의: ${t.name || t.amenity}`).addTo(this.layerGroup);
        } else if (t.leisure === 'park') {
          green++;
          if (pLat) L.circleMarker([pLat, pLon], { radius: 6, color: '#fff', weight: 1, fillColor: '#10b981', fillOpacity: 0.9 })
            .bindPopup(`🌳 공원: ${t.name || '공원'}`).addTo(this.layerGroup);
        } else if (t.building) {
          building++;
        }
      });

      const sTransit = Math.min(100, Math.round((transit / 18) * 100));
      const sAmenity = Math.min(100, Math.round((amenity / 45) * 100));
      const sGreen   = Math.min(100, Math.round((green / 6) * 100));
      const sDensity = Math.min(100, Math.round((building / 180) * 100));
      const total = Math.round(sTransit * 0.35 + sAmenity * 0.3 + sGreen * 0.2 + sDensity * 0.15);

      document.getElementById('ainoTotalScore').textContent = total;
      document.getElementById('barTransit').style.width = `${sTransit}%`;
      document.getElementById('valTransit').textContent = sTransit;
      document.getElementById('barAmenity').style.width = `${sAmenity}%`;
      document.getElementById('valAmenity').textContent = sAmenity;
      document.getElementById('barGreen').style.width = `${sGreen}%`;
      document.getElementById('valGreen').textContent = sGreen;
      document.getElementById('barDensity').style.width = `${sDensity}%`;
      document.getElementById('valDensity').textContent = sDensity;

      const grade = total >= 80 ? '최우수 (S등급 · 초역세권/고밀도 복합입지)' :
                    total >= 60 ? '우수 (A등급 · 균형 잡힌 도심 입지)' :
                    total >= 40 ? '보통 (B등급 · 중밀도 주거/근린 입지)' : '여유 (C등급 · 저밀도/자연친화 입지)';

      reportEl.textContent =
`[AI 한국 대지 입지 진단 리포트]
• 좌표: ${lat.toFixed(4)}, ${lng.toFixed(4)} (반경 ${r}m)
• 종합 등급: ${grade}
• 검출 현황: 대중교통 ${transit}개소 · 생활편의 ${amenity}개소 · 공원 ${green}개소 · 건물 ${building}동
• 핵심 코멘트: ${sTransit >= 70 ? '대중교통 접근성이 매우 우수하며' : '차량/보조교통 연계 검토가 필요하며'}, ${sGreen >= 50 ? '주변 녹지 환경이 쾌적합니다.' : '대지 내 공개공지·조경 확보를 권장합니다.'}`;
    } catch (e) {
      reportEl.textContent = `⚠️ 분석 중 오류가 발생했습니다 (${e.message}). 잠시 후 다시 시도해주세요.`;
    }
  }
};

// 모듈 등록
window.Modules.coastal = CoastalModule;
window.Modules.cadmapper = CadMapperModule;
window.Modules.streetmix = StreetmixModule;
window.Modules.aino = AinoModule;
