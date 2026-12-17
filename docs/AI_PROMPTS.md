# AI Asset & Motion Prompt Templates / AI 快速生成素材與動作提示詞

Copy and paste any prompt below into **ChatGPT, Gemini, Claude, DeepSeek, or Grok** (with or without a reference image) to instantly generate 3D props, character poses, multi-actor animations, or full 3D scenes for **Director Studio Unified v2.0**.

直接複製以下任一提示詞貼給 **ChatGPT / Gemini / Claude / DeepSeek / Grok**（可附參考圖或平面草圖），產出的代碼或 `.json` 就能直接匯入本工具使用。

---

## 1. Generate 3D Blockout Props / 生成 3D 白模道具（免開 Blender）

> **Where to paste / 貼上位置**：Left Sidebar → `🧩 AI Code 3D` (`🧩 AI 代碼建模`) → Paste code → `✨ Build & Add`

### 繁體中文提示詞
```text
請根據我提供的圖片（或描述），寫一段「Three.js 純幾何白模建模」JavaScript 代碼，讓我直接貼進 3D 導演台生成 3D 物件。

【嚴格規則】
1. 不要寫 import、scene、camera、renderer 或動畫迴圈。
2. 系統已提供變數：
   - THREE（完整 Three.js 物件）
   - group（空的 THREE.Group，把所有 Mesh 加到 group 裡即可：group.add(mesh)）
   - RoundedBoxGeometry(width, height, depth, segments, radius)（圓角方塊，適合家具、靠背、機身）
3. 座標與單位：
   - Y 軸朝上（+Y = 上），地板在 y = 0，正面朝 +Z。
   - 使用真實公尺尺寸（例如：椅子高 0.80m、桌子高 0.75m、汽車長 4.2m、手機長 0.16m）。
4. 材質請用 THREE.MeshStandardMaterial({ color: 0x..., roughness: 0.5, metalness: 0.1 })，用簡潔低飽和配色區分結構。
5. 只輸出純 JavaScript 代碼塊，不要額外解說。

我要做的物件：【填入物件描述，或直接附上參考圖】
```

### English Prompt
```text
Based on my description (or attached reference image), write a pure Three.js geometric blockout JavaScript snippet for Director Studio Unified.

Strict Rules:
1. Do NOT write import, scene, camera, renderer, or animation loops.
2. Pre-provided variables:
   - THREE (full Three.js library)
   - group (an empty THREE.Group — simply add meshes via group.add(mesh))
   - RoundedBoxGeometry(width, height, depth, segments, radius)
3. Coordinate system & real-world scale (meters):
   - Y-up (+Y is up), floor at y = 0, front facing +Z.
   - Use realistic meter dimensions (e.g., chair ~0.80m tall, desk ~0.75m, car ~4.2m long).
4. Use THREE.MeshStandardMaterial({ color: 0x..., roughness: 0.5, metalness: 0.1 }) with clean, low-saturation clay colors.
5. Output ONLY the JavaScript code block with no extra commentary.

Target prop: [Describe your prop or attach an image]
```

---

## 2. Generate Static Poses & Single-Actor Dynamic Actions / 生成單人靜態姿勢與動態動作（`.json`）

> **Where to import / 匯入位置**：Save output as `.json` → Right Panel `Pose` (`動作`) → `📂 Import (.json)` (`📂 匯入動作檔`)  
> *(Tip: You can generate a JSON array `[ {...}, {...} ]` to batch-import multiple poses/actions at once!)*

### 繁體中文提示詞
```text
請幫我設計【填入數量與題材，例如：5 個靜態姿勢＋3 個單人動態動作】，並輸出為單一 JSON 陣列 `[ ... ]`，讓我直接批次匯入 3D 導演台動作庫。

【骨架與物理限制（務必遵守）】
- 11 個核心關節（歐拉角 [X, Y, Z]，單位：度）：
  hips, spine, head, leftUpperArm, leftForearm, rightUpperArm, rightForearm, leftThigh, leftShin, rightThigh, rightShin
- 可選 4 個末端關節：leftHand, rightHand, leftFoot, rightFoot
- 手肘（leftForearm[0], rightForearm[0]）必須 <= 0（範圍 -15 ~ -125，禁止反折）
- 膝蓋（leftShin[0], rightShin[0]）必須 >= 0（範圍 0 ~ 125，禁止反折）
- 手臂前舉 UpperArm[0] < 0；大腿前抬 Thigh[0] < 0（坐姿約 -85）
- hipsY（公尺）：站立 0.94~0.96｜微蹲 0.72~0.82｜坐/單膝跪 0.54~0.64｜躺/倒地 0.16~0.25

【格式範例】
靜態姿勢：
{ "key": "unique_id", "label": "中文名稱", "en": "English desc", "hipsY": 0.94, "joints": { "hips": [0,0,0], ... } }

單人動態動作：
{
  "key": "unique_dyn_id", "label": "蹲下躲避", "duration": 1.2,
  "frames": [
    { "t": 0.0, "poseData": { "hipsY": 0.95, "joints": { ... } } },
    { "t": 1.2, "poseData": { "hipsY": 0.56, "joints": { ... } } }
  ]
}

只輸出純 JSON，不要額外文字說明。
```

### English Prompt
```text
Design [e.g., 5 static poses + 3 single-actor dynamic actions] for [describe theme] and output a single JSON array `[ ... ]` ready to batch-import into Director Studio Unified.

Rig & Physics Constraints (Strict):
- 11 core joints (Euler degrees [X, Y, Z]):
  hips, spine, head, leftUpperArm, leftForearm, rightUpperArm, rightForearm, leftThigh, leftShin, rightThigh, rightShin
- Optional 4 end joints: leftHand, rightHand, leftFoot, rightFoot
- Elbows (leftForearm[0], rightForearm[0]) MUST be <= 0 (-15 to -125).
- Knees (leftShin[0], rightShin[0]) MUST be >= 0 (0 to 125).
- Forward arm raise: UpperArm[0] < 0; forward thigh lift: Thigh[0] < 0 (seated ~ -85).
- hipsY (meters): standing 0.94–0.96 | crouch 0.72–0.82 | seated/kneeling 0.54–0.64 | lying 0.16–0.25.

Formats:
Static: { "key": "unique_id", "label": "Pose Name", "hipsY": 0.94, "joints": { ... } }
Dynamic: { "key": "unique_dyn", "label": "Action Name", "duration": 1.5, "frames": [{ "t": 0.0, "poseData": { "hipsY": 0.95, "joints": { ... } } }, ...] }

Output valid JSON only.
```

---

## 3. Generate Multi-Actor Group Actions / 生成多人互動動作（`.json`）

> **Where to import / 匯入位置**：Save as `.json` → Right Panel `Pose` (`動作`) → `📂 Import (.json)`  
> *(When applied to 1 selected mannequin, the studio automatically spawns the remaining actors!)*

```text
請幫我設計一個【2人 / 3人】互動動作（題材：【例如：雙人對峙推擠 / 三人勸架拉開】），輸出為 Director Studio Unified v2.0 多人動作 JSON：

規則：
- 以互動中心為原點 [0, 0, 0]、朝向 0°，使用 Y-Up 公尺座標（relPos: [x, y, z], relRot: [rx, ry, rz] 度）。
- 嚴格遵守手肘 X <= 0、膝蓋 X >= 0、所有關節完整（11 核心關節）。

格式：
{
  "key": "unique_group_id",
  "label": "互動動作名稱",
  "roleCount": 2,
  "duration": 3.0,
  "roles": [
    {
      "roleName": "Actor A",
      "frames": [
        { "t": 0.0, "relPos": [0, 0, -0.7], "relRot": [0, 0, 0], "poseData": { "hipsY": 0.94, "joints": { ... } } },
        { "t": 3.0, "relPos": [0, 0, -0.4], "relRot": [0, 0, 0], "poseData": { "hipsY": 0.92, "joints": { ... } } }
      ]
    },
    {
      "roleName": "Actor B",
      "frames": [
        { "t": 0.0, "relPos": [0, 0, 0.7], "relRot": [0, 180, 0], "poseData": { "hipsY": 0.94, "joints": { ... } } },
        { "t": 3.0, "relPos": [0, 0, 0.9], "relRot": [0, 180, 0], "poseData": { "hipsY": 0.90, "joints": { ... } } }
      ]
    }
  ]
}
只輸出純 JSON。
```

---

## 4. 2D Floorplan / Blocking Sketch → Full 3D Scene / 2D 平面圖與走位草圖轉 3D 場景（`.json`）

> **Where to import / 匯入位置**：Save as `.json` → Topbar `📂 Load` (`📂 讀檔`)

```text
我附上一張 2D 室內平面圖（或角色走位草圖）。請嚴格依照 Three.js Y-Up 公尺座標（地板 y=0，1m = 100cm），生成一份可直接由 Director Studio Unified v2.0 讀取的完整場景 .json：

1. 頂層結構：{ "version": 2, "coordSystem": "z-up", "stageScale": 1, "aspect": "16:9", "lightPreset": "studio", "cameras": [...], "timeline": { "duration": 10, "fps": 30, "useCuts": true, "cuts": [...], "keyframes": [...] }, "objects": [...] }
2. 隔間牆壁與家具請用 propKey: "box" 搭配 "boxSize": [寬X, 高Y, 深Z]（原點在底部中心），靜態牆面與地板請加 "locked": true 防止誤選。
3. 角色請用 type: "mannequin"（身高 1.70m），依草圖箭頭建立 paths[] 3D 移動路徑與 motionClips[]（"walk" / "idle"），並在起點／終點建立姿勢關鍵影格。
4. 建立 2～3 台電影感機位（cameras[]）並在 timeline.cuts[] 安排切鏡時間點。
5. 只輸出純 JSON。

劇情說明：【例如：Anna 從臥室起床，繞過床尾走出房門，走到客廳沙發坐下，總長 10 秒】
```
