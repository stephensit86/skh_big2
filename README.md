# 香港經典鋤大弟 (Big Two) — Netlify 多人連線版

本專案將原本依賴公共 MQTT / `ntfy.sh` 中繼的多人對戰改為 **Netlify Functions + Netlify Blobs（Strong Consistency）** 雲端伺服器架構：

- **同源 HTTPS 443 連線**（`/api/rooms`）：無 CORS 限制、無防火牆擋 Port 問題。
- **真正伺服器儲存房間狀態**：房主切換至 WhatsApp / WeChat 分享房號時，其他玩家仍能即時找到並加入房間。
- **樂觀鎖防衝突（ETag `onlyIfMatch`）**：多名真人同時加入或出牌不會互蓋資料。
- **伺服器統一推進 AI 回合**：房主短暫背景化也不會令 AI 卡住。
- **不需額外註冊 Firebase / Supabase**：只需一個免費 Netlify 帳號即可部署。

---

## 專案結構

```text
big2-netlify/
├── netlify.toml                  # Netlify 靜態目錄與 Functions 設定
├── package.json                  # 依賴 @netlify/blobs
├── netlify/
│   └── functions/
│       └── rooms.mjs             # 房間建立、加入、開局、出牌、AI 推進 API (/api/rooms)
└── public/
    └── index.html                # 完整鋤大弟前端遊戲（保留單人模式 + 雲端多人模式）
```

---

## 部署到 Netlify（兩種方式任選其一）

> **注意：** 請勿使用 Netlify Drop（拖曳資料夾上傳），因為 Netlify Drop 只會上傳靜態網頁，不會部署 `netlify/functions` 伺服器端 API。請使用以下任一方式部署：

### 方法 A：透過 GitHub 連結 Netlify（最簡單，推薦）
1. 將 `big2-netlify` 資料夾內的檔案推送到你的 GitHub repository。
2. 登入 [Netlify](https://app.netlify.com/) → 點擊 **Add new site** → **Import an existing project** → 選擇 GitHub 並連結該 repo。
3. 確認設定（Netlify 會自動讀取 `netlify.toml`）：
   - **Publish directory:** `public`
   - **Functions directory:** `netlify/functions`
4. 點擊 **Deploy site**。
5. 部署完成後，打開 Netlify 產生的 `https://你的站名.netlify.app` 網址即可跨手機／跨電腦多人對戰！

### 方法 B：使用 Netlify CLI 直接從本機部署
```bash
cd big2-netlify
npm install
npx netlify-cli login
npx netlify-cli init
npx netlify-cli deploy --prod
```

### 本機測試（可同時開多個瀏覽器視窗測試多人）
```bash
cd big2-netlify
npm install
npx netlify-cli dev
```
打開終端機顯示的 `http://localhost:8888` 即可測試完整多人連線（含本機模擬的 Netlify Blobs）。
