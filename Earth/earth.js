"use strict";

// 1. 전역 변수 및 메시/시뮬레이션 상태 설정
var gl, program;

// 구면 격자 분할 해상도 (위도 90등분 x 경도 180등분) 및 기본 지구 반지름
var LAT_BANDS = 90, LON_BANDS = 180, BASE_RADIUS = 1.5;

// WebGL 버퍼 객체 및 전체 인덱스 개수
var posBuffer, normalBuffer, elevBuffer, latLonBuffer, indexBuffer, numIndices = 0;

// 지구 자전, 태양 광원 위치, 지형 돌출 배율 상태 변수
var earthRotation = 230.0, earthRotSpeed = 0.4, isEarthRotating = true;
var sunLongitude = 35.0, sunLatitude = 15.0, elevationScale = 0.12;

// 마우스 드래그/휠 기반 관찰 카메라 구면 좌표 변수
var camYaw = 0.0, camPitch = 15.0, camDistance = 4.6, isDragging = false, lastX = 0, lastY = 0;

// 2. 위·경도 기반 주요 지형 데이터 정의
// AI를 이용해 실제 세계 지도의 주요 대륙의 위·경도 좌표와 영향 반경, 고도 가중치를 근사 배열로 구성함.
// 형식: [중심위도(deg), 중심경도(deg), 위도반경, 경도반경, 고도가중치]
var REGIONS = [
    [56, 75, 20, 48, 0.72], [36, 108, 14, 20, 0.68], [49, 16, 10, 18, 0.62],   // 유라시아 대륙
    [22, 79, 9, 8, 0.68], [24, 45, 9, 11, 0.65], [15, 102, 8, 7, 0.56],        // 인도, 아라비아 반도, 동남아시아
    [37.5, 127.5, 3.2, 2.3, 0.62], [36.5, 138, 4, 2.5, 0.58],                  // 한반도 및 일본 열도
    [22, 14, 12, 20, 0.68], [4, 22, 12, 14, 0.68], [-18, 24, 12, 10, 0.70],    // 아프리카 대륙
    [56, -106, 14, 26, 0.70], [39, -98, 11, 22, 0.68], [64, -152, 6, 12, 0.68],// 북아메리카 대륙
    [72, -42, 8, 14, 0.72], [-7, -62, 12, 14, 0.68], [-26, -64, 14, 9, 0.66],  // 그린란드 및 남아메리카 대륙
    [-25, 134, 9, 15, 0.68], [-42, 173, 4, 2.5, 0.55],                         // 오세아니아
    [32.5, 86, 5.5, 12, 0.68], [-16, -69, 16, 3.2, 0.58],                      // 주요 고산 지대
    [44, -112, 12, 5, 0.48], [46.5, 10.5, 2.5, 5, 0.45],                       // 주요 고산 지대
    [15, 146, 8, 8, -0.35], [-20, -135, 22, 35, -0.25]                         // 심해 지형
];

// 3. WebGL 초기화 및 프로그램 시작점
window.onload = function init() {
    var canvas = document.getElementById("gl-canvas");
    gl = WebGLUtils.setupWebGL(canvas);
    if (!gl) { alert("WebGL 초기화 실패"); return; }

    // 뷰포트, 배경색, 은면 제거(Depth Test & Back-face Culling) 설정
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.01, 0.02, 0.05, 1.0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);

    // 셰이더 컴파일/링크 및 프로그램 활성화
    program = initShaders(gl, "vertex-shader", "fragment-shader");
    gl.useProgram(program);

    // 정점 속성 및 인덱스용 WebGL 버퍼 생성
    posBuffer = gl.createBuffer();
    normalBuffer = gl.createBuffer();
    elevBuffer = gl.createBuffer();
    latLonBuffer = gl.createBuffer();
    indexBuffer = gl.createBuffer();

    // 3D 지구 메시 생성, 이벤트 리스너 등록, 렌더링 루프 시작
    buildEarthMesh();
    setupEvents(canvas);
    render();
};

// 4. 위·경도 좌표를 이용한 고도 계산 함수
// AI를 이용해 해안선 및 산맥의 세부 굴곡을 근사함.
function getElevationFromLatLon(lat, lon, ux, uy, uz) {
    var elev = -0.45; // 기본 해저 깊이 초기값

    // 정의된 주요 지형 좌표(REGIONS)와의 거리를 계산하여 가우시안 형태로 고도 누적
    for (var k = 0; k < REGIONS.length; k++) {
        var r = REGIONS[k];
        var dLat = (lat - r[0]) / r[2];
        var dLon = (lon - r[1]) / r[3];

        // 경도 -180도 ~ +180도 경계면에서의 거리 연속성 보정
        if (dLon > 180.0 / r[3]) dLon -= 360.0 / r[3];
        if (dLon < -180.0 / r[3]) dLon += 360.0 / r[3];

        elev += r[4] * Math.exp(-(dLat * dLat + dLon * dLon));
    }

    // 남위 66도 이하 남극 대륙 고도 반영
    if (lat < -66.0) elev += Math.min(0.85, (-66.0 - lat) / 14.0 * 0.85);

    // 서로 다른 주기의 삼각함수 노이즈를 더해 자연스러운 해안선과 지형 기복 생성
    elev += Math.sin(ux * 7.0) * Math.cos(uy * 7.0) * Math.sin(uz * 7.0) * 0.14
          + Math.sin(ux * 18.0) * Math.cos(uy * 18.0) * Math.sin(uz * 18.0) * 0.06;

    // 최종 고도 값을 [-1.0, +1.0] 범위로 정규화하여 반환
    return Math.max(-1.0, Math.min(1.0, elev));
}

// 5. 구면 메시 생성, 고도 돌출, 법선 벡터 재계산 및 버퍼 업로드
// 버퍼 데이터를 셰이더의 attribute 변수에 바인딩하는 공통 헬퍼 함수
function bindAttr(buf, data, name, size, usage) {
    var loc = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(loc);
}

function buildEarthMesh() {
    var numVerts = (LAT_BANDS + 1) * (LON_BANDS + 1);
    var positions = new Float32Array(numVerts * 3);
    var normals = new Float32Array(numVerts * 3);
    var elevations = new Float32Array(numVerts);
    var latLons = new Float32Array(numVerts * 2);

    // 위도(+90°~-90°)와 경도(-180°~+180°) 격자를 순회하며 3D 정점 좌표 생성
    var idx = 0;
    for (var i = 0; i <= LAT_BANDS; i++) {
        var latDeg = 90.0 - (i / LAT_BANDS) * 180.0;
        var phi = radians(latDeg);
        for (var j = 0; j <= LON_BANDS; j++) {
            var lonDeg = -180.0 + (j / LON_BANDS) * 360.0;
            var lambda = radians(lonDeg);

            // 구면 좌표계 공식을 이용해 단위 구 표면의 방향 벡터 (ux, uy, uz) 계산
            var ux = Math.cos(phi) * Math.sin(lambda);
            var uy = Math.sin(phi);
            var uz = Math.cos(phi) * Math.cos(lambda);

            // 위·경도에 해당하는 고도를 계산하고, 육지(elev > 0)는 반지름 방향으로 돌출
            var elev = getElevationFromLatLon(latDeg, lonDeg, ux, uy, uz);
            var r = BASE_RADIUS + elevationScale * Math.max(0.0, elev);

            positions.set([r * ux, r * uy, r * uz], idx * 3);
            elevations[idx] = elev;
            latLons.set([latDeg, lonDeg], idx * 2);
            idx++;
        }
    }

    // 고도 돌출로 변형된 지형 표면의 법선 벡터(Vertex Normal) 재계산
    var stride = LON_BANDS + 1;
    for (var i = 0; i <= LAT_BANDS; i++) {
        var iN = Math.max(0, i - 1), iS = Math.min(LAT_BANDS, i + 1);
        for (var j = 0; j <= LON_BANDS; j++) {
            var jW = (j === 0) ? LON_BANDS - 1 : j - 1;
            var jE = (j === LON_BANDS) ? 1 : j + 1;
            var p = function(k) { return vec3(positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]); };

            var normal = cross(subtract(p(i * stride + jE), p(i * stride + jW)),
                               subtract(p(iN * stride + j), p(iS * stride + j)));
            normal = (length(normal) < 1e-6) ? vec3(0, i === 0 ? 1 : -1, 0) : normalize(normal);
            normals.set(normal, (i * stride + j) * 3);
        }
    }

    // 사각형 격자를 반시계 방향(CCW) 삼각형 2개씩 분할하여 인덱스 배열 구성
    var indices = new Uint16Array(LAT_BANDS * LON_BANDS * 6), ptr = 0;
    for (var i = 0; i < LAT_BANDS; i++) {
        for (var j = 0; j < LON_BANDS; j++) {
            var tl = i * stride + j, bl = (i + 1) * stride + j;
            indices.set([tl, bl, bl + 1, tl, bl + 1, tl + 1], ptr);
            ptr += 6;
        }
    }
    numIndices = indices.length;

    // 정점 속성 데이터 및 삼각형 인덱스를 GPU 버퍼로 전송
    bindAttr(posBuffer, positions, "vPosition", 3, gl.DYNAMIC_DRAW);
    bindAttr(normalBuffer, normals, "vNormal", 3, gl.DYNAMIC_DRAW);
    bindAttr(elevBuffer, elevations, "vElevation", 1, gl.STATIC_DRAW);
    bindAttr(latLonBuffer, latLons, "vLatLon", 2, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
}

// 6. 프레임별 애니메이션 및 행렬/조명 렌더링 루프
function render() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 자전 활성화 상태일 때 프레임마다 회전 각도 누적
    if (isEarthRotating) earthRotation = (earthRotation + earthRotSpeed) % 360.0;

    // 원근 투영 행렬(Perspective) 및 구면 카메라 좌표 기반 뷰 행렬(lookAt) 계산
    var canvas = document.getElementById("gl-canvas");
    var proj = perspective(45.0, canvas.width / canvas.height, 0.1, 50.0);

    var yaw = radians(camYaw), pitch = radians(camPitch);
    var eye = vec3(camDistance * Math.cos(pitch) * Math.sin(yaw),
                   camDistance * Math.sin(pitch),
                   camDistance * Math.cos(pitch) * Math.cos(yaw));
    var view = lookAt(eye, vec3(0, 0, 0), vec3(0, 1, 0));

    // 모델 변환 행렬: 지구 자전축 기울기(-23.5도) 적용 후 Y축 기준 자전
    var mv = mult(view, mult(rotateZ(-23.5), rotateY(earthRotation)));
    var nMat = normalMatrix(mv, true);

    // 태양 경도·고도 각도에 따른 광원 위치(카메라 좌표계) 및 빛의 색조 계산
    var sLon = radians(sunLongitude), sLat = radians(sunLatitude);
    var lightEye = mult(view, vec4(12 * Math.cos(sLat) * Math.sin(sLon), 12 * Math.sin(sLat), 12 * Math.cos(sLat) * Math.cos(sLon), 1.0));
    var f = Math.abs(sunLatitude) / 60.0;
    var lightColor = vec3(1.0, 0.92 + 0.08 * (1.0 - f), 0.84 + 0.16 * (1.0 - f));

    // 셰이더 Uniform 변수 전달 및 삼각형 메시 그리기
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uModelViewMatrix"), false, flatten(mv));
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uProjectionMatrix"), false, flatten(proj));
    gl.uniformMatrix3fv(gl.getUniformLocation(program, "uNormalMatrix"), false, flatten(nMat));
    gl.uniform4fv(gl.getUniformLocation(program, "uLightPosition"), flatten(lightEye));
    gl.uniform3fv(gl.getUniformLocation(program, "uLightColor"), flatten(lightColor));

    gl.drawElements(gl.TRIANGLES, numIndices, gl.UNSIGNED_SHORT, 0);
    requestAnimFrame(render);
}

// 7. UI 버튼·슬라이더 및 마우스 카메라 제어 이벤트 등록
function setupEvents(canvas) {
    // 자전 ON/OFF 토글 버튼
    document.getElementById("btn-toggle-earth").onclick = function () {
        isEarthRotating = !isEarthRotating;
        this.textContent = "지구 자전: " + (isEarthRotating ? "ON" : "OFF");
    };

    // 자전 속도, 태양 경도·고도, 지형 고도 배율 슬라이더 조작
    document.getElementById("slider-rot-speed").oninput = function (e) {
        earthRotSpeed = parseFloat(e.target.value);
        document.getElementById("val-rot-speed").textContent = earthRotSpeed.toFixed(2);
    };
    document.getElementById("slider-sun-angle").oninput = function (e) {
        sunLongitude = parseFloat(e.target.value);
        document.getElementById("val-sun-angle").textContent = sunLongitude + "°";
    };
    document.getElementById("slider-sun-elev").oninput = function (e) {
        sunLatitude = parseFloat(e.target.value);
        document.getElementById("val-sun-elev").textContent = sunLatitude + "°";
    };
    document.getElementById("slider-elev-scale").oninput = function (e) {
        elevationScale = parseFloat(e.target.value);
        document.getElementById("val-elev-scale").textContent = elevationScale.toFixed(2);
        buildEarthMesh(); // 고도 배율 변경 시 정점 높이와 법선 벡터 즉시 재계산
    };

    // 시점 초기화 버튼
    document.getElementById("btn-reset-view").onclick = function () {
        camYaw = 0.0; camPitch = 15.0; camDistance = 4.6;
    };

    // 마우스 드래그(카메라 회전) 및 휠(줌 인/아웃) 이벤트
    canvas.onmousedown = function (e) { isDragging = true; lastX = e.clientX; lastY = e.clientY; };
    window.onmouseup = function () { isDragging = false; };
    window.onmousemove = function (e) {
        if (!isDragging) return;
        camYaw -= (e.clientX - lastX) * 0.4;
        camPitch = Math.max(-85, Math.min(85, camPitch + (e.clientY - lastY) * 0.4));
        lastX = e.clientX; lastY = e.clientY;
    };
    canvas.onwheel = function (e) {
        e.preventDefault();
        camDistance = Math.max(2.2, Math.min(10.0, camDistance + e.deltaY * 0.002));
    };
}