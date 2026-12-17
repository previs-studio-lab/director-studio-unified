# Director Studio Unified v2.0

**Browser-Based 3D Pre-Visualization, Camera Blocking & Multi-Actor Posing Studio**  
**純網頁 3D 電影白模預演、鏡頭調度與多人動作排戲工具**

[![Platform](https://img.shields.io/badge/Platform-Desktop%20%26%20iPad-0ea5e9?style=flat-square)](#)
[![Engine](https://img.shields.io/badge/Engine-Three.js%20%2B%20WebCodecs-6366f1?style=flat-square)](#)
[![Language](https://img.shields.io/badge/UI-English%20%2F%20%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87-10b981?style=flat-square)](#)
[![Privacy](https://img.shields.io/badge/Runtime-100%25%20Client--Side-f59e0b?style=flat-square)](#)

> **🚀 Live Demo / 線上試玩**：https://previs-studio-lab.github.io/director-studio-unified/

![Director Studio Unified v2.0 Overview](docs/images/hero-overview.png)

---

## Real-World Workflow Sample / 實戰流程範例：從 2D 平面圖到 3D 動畫預演

Here is an example of how **Director Studio Unified** bridges 2D ideas and 3D pre-visualization with AI assistance:  
以下展示如何透過 AI 協助，將一張簡單的 **2D 平面圖與走位草圖**，兩步轉化為可自由運鏡與算圖的 **3D 多機位動畫預演**：

| Step 1: 2D Floorplan → 1:1 3D Apartment Blockout | Step 2: 2D Blocking Sketch → 3D Animated Multi-Cam Scene |
| :---: | :---: |
| ![2D Floorplan Input](docs/images/sample/step0-floorplan.png) | ![2D Blocking Sketch Input](docs/images/sample/step2-blocking-sketch.png) |
| **Input**: 2D floorplan with cm dimensions (Bedroom, Living Room, Kitchen, Bathroom). | **Input**: Draw actor start/end positions & walking route (*"Anna wakes up, walks out to the living room sofa and sits down"*). |
| ![3D Apartment Blockout](docs/images/sample/step1-3d-layout.jpg) | ![3D Animated Blocking Result](docs/images/sample/step3-3d-blocking-result.jpg) |
| **Result**: Auto-generated 1:1 3D walls, windows, and furniture blockout inside the studio.<br>📂 [Download Step 1 Scene (`apartment-300cm-previs.json`)](docs/samples/apartment-300cm-previs.json) | **Result**: Auto-placed actors, 3D walk path, pose keyframes, and `CAM1 → CAM2` timeline cuts ready for one-click **MP4 Export**.<br>📂 [Download Step 2 Scene (`apartment-anna-tom-10s.json`)](docs/samples/apartment-anna-tom-10s.json) |

> **🎬 Step 3 — Raw 10s Exported Previs MP4 (Unedited AI Output) / 10 秒匯出成片示範（AI 原生生成、零手動修改）**：  
> *To show the current capability honestly, this 10-second clip was exported directly from the AI-generated scene **without any manual edits**. With just a few quick manual adjustments in the studio, it is ready for production use!*  
> *為了真實呈現目前進度，這支 10 秒預演影片是直接匯出 AI 原生生成的結果（未做任何手動修飾），實際使用時只需在畫面中微調幾下即可投入拍片！*  
> *(Upload note: After pushing to GitHub, edit `README.md` on GitHub and drag-and-drop `docs/images/sample/step4-raw-ai-previs-10s.mp4` right here for native inline video playback!)*

---

## AI Asset & Motion Prompt Templates / 用 AI 快速生成道具、動作與場景

Want to rapidly generate custom 3D blockout props, single/multi-actor `.json` motion libraries, or full 3D scenes from your own floorplan using **ChatGPT, Gemini, Claude, DeepSeek, or Grok**?

👉 **See ready-to-copy bilingual prompt templates in [`docs/AI_PROMPTS.md`](docs/AI_PROMPTS.md)**:
1. **3D Blockout Props** — Paste AI-generated Three.js code directly into `🧩 AI Code 3D` (`🧩 AI 代碼建模`)
2. **Static Poses & Dynamic Actions (`.json`)** — With built-in 15-joint & physics constraints (`elbow <= 0`, `knee >= 0`)
3. **Multi-Actor Group Actions (`.json`)** — Anchor-relative 2–3 actor choreography with auto-spawn
4. **2D Floorplan / Sketch → 3D Scene (`.json`)** — Full room layout, paths, and camera cuts

---

## Vision & Acknowledgements / 緣起與願景

### 中文說明
本專案的誕生，特別感謝近年 **AI 開發工具的快速進步**，讓個人創作者也能從零打造完整的 3D 互動應用程式。

我的核心目標是實現 **「AI 白模製片可視化自動化」** 的完整工作流——讓任何創作者無需繁重門檻，就能將腦海中的分鏡、走位、光影與鏡頭語言轉化為可視化 3D 白模與 AI 參考素材，**讓人人都可以製作出心目中的影片**。

目前專案仍處於持續演進階段，距離理想中的全自動化流程仍有進步空間。誠摯歡迎各位創作者、開發者與導演試用，並透過 **GitHub Issues / Discussions** 分享您的使用體驗、問題回報與功能構想，與我們一同將這套工具打磨得更加完善。

### English
This project was made possible thanks to the rapid advancement of modern **AI development tools**, enabling independent creators to build full-featured 3D interactive software from the ground up.

The ultimate goal of **Director Studio Unified** is to achieve an **automated AI 3D blockout pre-visualization workflow**—lowering the barrier to cinematic staging, camera language, and character blocking so **anyone can bring the film in their mind to life**.

As this project is still actively evolving toward full automation, it is not yet the final form. Everyone is warmly invited to try it out and join the discussion via **GitHub Issues / Discussions** to help refine features, report bugs, and shape the future of open-source AI filmmaking tools together.

---

## Core Features / 核心功能一覽

### 1. 3D Stage & Multi-Camera Blocking / 3D 場景調度與多機位系統
- **Virtual Cinema Cameras / 虛擬電影機位**：精確控制等效焦段（mm）、視角（FOV）、荷蘭角（Dutch Roll）、即時景深（DoF）、自動運鏡（Dolly / Pan / Orbit / Crane / Handheld）與目標追蹤（Target Track）。
- **Multi-Cam Switching & PiP / 多機位切換與成片監看小窗**：支援即時 `PGM` 成片預覽小窗（最多額外擴充 3 格機位監看）、快捷鍵 `1–9` 切鏡與時間軸自動硬切／平滑轉場。
- **Rapid Blockout & Scene Assets / 快速白模與場景素材**：內建常用白模道具、雙人劇情互動套組、3D 體積特效（煙霧／火焰／光點）、2D 鋼筆擠出 3D 白模與 AI Three.js 代碼即時建模。

### 2. Character Posing & Animation / 角色姿態與動畫工具
- **Articulated Rigs & Direct IK / 關節人偶與直覺拉骨架**：支援簡約與五指關節人偶（含一鍵手勢與手掌綁物）；提供 5 顆藍色 IK 拖曳球與 10 顆綠色關節點，可直接拖拉調整全身姿態。
- **Standalone Pose Studio / 獨立動作工作室**：純淨單人調動作視窗，支援**前後關鍵影格洋蔥皮殘影（Onion Skin）**、參考底圖對照（支援 `Ctrl+V` 貼圖）、鏡像翻轉與內建迷你時間軸。
- **3D Motion Paths & Procedural Loops / 3D 空間路徑與循環動作**：在場景中拉出 3D 行走路徑線與箭頭，支援停留／定格標記、自動轉向與位移自動補走路。
- **External Models & Mocap / 外部模型與動作擷取**：支援匯入 `.glb` / `.gltf` / `.vrm` 角色、Mixamo `.fbx` 動捕檔，以及 100% 瀏覽器本地端 MediaPipe 照片／短片多人姿勢擷取。

![Pose Studio with Onion Skin](docs/images/pose-studio.png)

### 3. AI Filmmaking & Export Pipeline / AI 製片工作流輸出
- **AI 3-Pass Export / 一鍵 AI 三通道輸出**：同機位精準輸出 **成片（Beauty）＋深度圖（Depth）＋法線圖（Normal）**，可直接餵給 ControlNet、ComfyUI、Flux 或 AI 影片模型控圖與控鏡。
- **Cinematography & Lighting Prompts / 攝影與光影提示詞生成**：依據目前 3D 機位焦段、景別、主體空間關係與布光比例，自動產出結構化中英分鏡與攝影提示詞。
- **Timeline MP4 & 3D Mesh Export / 時間軸 MP4 與 3D 模型匯出**：內建瀏覽器 WebCodecs 逐幀無掉幀算圖輸出 `.mp4`（亦支援即時導播錄影），並可將場景或群組匯出為標準 `.GLB` / `.OBJ` 進 Blender 繼續精修。

![AI 3-Pass Export Showcase](docs/images/ai-3pass-showcase.png)

### 4. Cross-Platform, iPad & Lightweight Design / 跨裝置、iPad 觸控與輕量設計
- **Zero-Install & 100% Client-Side / 免安裝、純瀏覽器本地運算**：不需註冊帳號、不收集隱私資料；純靜態部署下，自訂動作庫自動儲存於瀏覽器 `localStorage` 並支援 `.json` 備份匯出。
- **iPad & Apple Pencil Ready / 平板觸控最佳化**：內建 **👆 觸控拉關節（Touch IK）** 模式（單指或 Apple Pencil 直接拖拉關節球、空白處轉視角）與 **左右側欄一鍵收合**，平板橫向也能擁有全寬 3D 畫布。
- **Bilingual UI & Laptop Lite Mode / 中英雙語與筆電輕量模式**：於頂部 **`⚙️ View`（`⚙️ 畫面設定`）** 內可一鍵切換 **English / 繁體中文**，並可開啟 **Laptop Lite Mode**（陰影 1024 / 1x 解析度 / 閒置節能）降低筆電與平板發熱。

![iPad Landscape Touch IK Mode](docs/images/ipad-mode.png)

---

## Quick Controls / 常用操作速查

| Action / 操作 | Desktop / 電腦 | iPad / 平板觸控 |
| :--- | :--- | :--- |
| **Orbit / Pan / Zoom（視角控制）** | Left-drag / Right-drag / Wheel | 1-finger drag (empty space) / 2-finger pinch & pan |
| **Direct Joint IK Drag（直接拉關節）** | Right-drag blue/green orbs (`Shift` = depth) | Enable **👆 Touch IK** → 1-finger / Apple Pencil drag |
| **Transform Gizmo（移動／旋轉／縮放）** | `W` / `E` / `R` | Tap toolbar `Move` / `Rotate` / `Scale` |
| **Director ↔ Program View（切換視角）** | `V` | Tap topbar `🎥 Director` / `📺 Program` |
| **Play / Pause Timeline（播放／暫停）** | `Space` | Tap timeline `▶ Play` |
| **Undo / Redo（還原／重做）** | `Ctrl+Z` / `Ctrl+Y` | Tap topbar `↩ Undo` / `↪ Redo` |
| **Expand 3D Canvas（放大畫布）** | Click `◀` / `▶` on viewport edges | Tap `◀` / `▶` on viewport edges |

---

## Feedback & Collaboration / 回饋與共同優化

We welcome all bug reports, workflow ideas, and feature requests!  
歡迎透過以下方式參與討論，協助我們推進「AI 白模製片可視化自動化」：

- **Bug Reports & Feature Requests / 問題回報與功能許願**：Please open a **GitHub Issue** in this repository.
- **Workflow Ideas & Showcases / 工作流交流與作品分享**：Feel free to start a thread in **GitHub Discussions**.
