"use strict";

var canvas;
var gl;

var points = [];
var colorPoints = [];   // 각 정점의 색상 저장

var bufferId;
var cBufferId;          // 색상 버퍼
var program;

var vPosition;
var vColor;

var divideCount = 0;    // 분할 횟수(시작은 0회)
var cindex = 4;         // 현재 선택된 색상 번호

// 사용할 색상 배열
var colors = [
    vec4(0.0, 0.0, 0.0, 1.0),  // black
    vec4(1.0, 0.0, 0.0, 1.0),  // red
    vec4(1.0, 1.0, 0.0, 1.0),  // yellow
    vec4(0.0, 1.0, 0.0, 1.0),  // green
    vec4(0.0, 0.0, 1.0, 1.0),  // blue
    vec4(1.0, 0.0, 1.0, 1.0),  // magenta
    vec4(0.0, 1.0, 1.0, 1.0)   // cyan
];

window.onload = function init()
{
    canvas = document.getElementById("gl-canvas");

    gl = WebGLUtils.setupWebGL(canvas);

    if (!gl)
    {
        alert("WebGL isn't available");
        return;
    }

    createCarpet(divideCount);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(1.0, 1.0, 1.0, 1.0);

    program = initShaders(gl, "vertex-shader", "fragment-shader");
    gl.useProgram(program);

    // 위치 버퍼 생성
    bufferId = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bufferId);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(points), gl.STATIC_DRAW);

    vPosition = gl.getAttribLocation(program, "vPosition");
    gl.vertexAttribPointer(vPosition, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vPosition);

    // 색상 버퍼 생성
    cBufferId = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cBufferId);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(colorPoints), gl.STATIC_DRAW);

    vColor = gl.getAttribLocation(program, "vColor");
    gl.vertexAttribPointer(vColor, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vColor);

    // 분할 횟수 변경
    document.getElementById("divideSlider").oninput = function()
    {
        divideCount = Number(this.value);
        document.getElementById("divideValue").innerHTML = divideCount;

        createCarpet(divideCount);
        updateBuffers();
        render();
    };

    // 색상 변경
    var m = document.getElementById("mymenu");

    m.addEventListener("click", function()
    {
        cindex = m.selectedIndex;

        // 현재 색상으로 Carpet을 다시 생성
        createCarpet(divideCount);
        updateBuffers();
        render();
    });

    render();
};

// Sierpinski Carpet 생성
function createCarpet(depth)
{
    points = [];
    colorPoints = [];
    divideSquare(-0.9, -0.9, 1.8, depth);
}

// 정사각형을 3x3으로 분할
function divideSquare(x, y, size, depth)
{
    if (depth === 0)
    {
        square(x, y, size);
        return;
    }

    var newSize = size / 3.0;

    for (var row = 0; row < 3; row++)
    {
        for (var col = 0; col < 3; col++)
        {
            // 가운데 영역 제외
            if (row === 1 && col === 1)
            {
                continue;
            }

            var newX = x + col * newSize;
            var newY = y + row * newSize;

            divideSquare(newX, newY, newSize, depth - 1);
        }
    }
}

// 하나의 정사각형을 두 개의 삼각형으로 생성
function square(x, y, size)
{
    var a = vec2(x, y);
    var b = vec2(x + size, y);
    var c = vec2(x + size, y + size);
    var d = vec2(x, y + size);

    // 정점 저장
    points.push(a);
    points.push(b);
    points.push(c);

    points.push(a);
    points.push(c);
    points.push(d);

    // 각 정점의 색상 저장
    for (var i = 0; i < 6; i++)
    {
        colorPoints.push(colors[cindex]);
    }
}

// 위치/색상 버퍼 업데이트
function updateBuffers()
{
    // 위치 버퍼 업데이트
    gl.bindBuffer(gl.ARRAY_BUFFER, bufferId);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(points), gl.STATIC_DRAW);

    // 색상 버퍼 업데이트
    gl.bindBuffer(gl.ARRAY_BUFFER, cBufferId);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(colorPoints), gl.STATIC_DRAW);
}

// 렌더링
function render()
{
    gl.clear(gl.COLOR_BUFFER_BIT);
    
    // 위치 버퍼 연결
    gl.bindBuffer(gl.ARRAY_BUFFER, bufferId);
    gl.vertexAttribPointer(vPosition, 2, gl.FLOAT, false, 0, 0);

    // 색상 버퍼 연결
    gl.bindBuffer(gl.ARRAY_BUFFER, cBufferId);
    gl.vertexAttribPointer(vColor, 4, gl.FLOAT, false, 0, 0);

    gl.drawArrays(gl.TRIANGLES, 0, points.length);
}
