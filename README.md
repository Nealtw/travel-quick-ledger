# 旅記快手 · Travel Quick Ledger PWA

離線優先的旅行快速記帳 PWA，支援 Android / iOS Safari「加入主畫面」與桌機鍵盤操作，使用 **Vite + React + TypeScript + Dexie (IndexedDB)** 建置，並相容於 **GitHub + Cloudflare Pages** 靜態託管。

## 核心特色

1. **極速記帳首頁**：預設焦點在金額輸入、大按鈕數字鍵盤（同步支援桌機實體鍵盤）、幣別記憶與即時台幣換算、歷史關鍵字晶片、非阻塞低耗電 GPS 與行程節點降級。
2. **2 秒自動收合補拍浮層**：儲存後立刻寫入 IndexedDB (`status: "draft"`)，提供「補拍一張（自動壓縮）」、「3秒語音」或「下一筆」。
3. **自動回憶快照（ContextSnapshot）與延後補齊佇列**：寫入時間戳、時區、離線狀態、時段語意、前後 10 分鐘相鄰帳目 (`nearbyRefs`)、行程節點；連網後背景補齊逆地理編碼（OpenStreetMap Nominatim）與參考匯率（`open.er-api.com`），且不覆蓋手動修改的 `finalTitle`。
4. **事後回憶與草稿補全**：回憶卡片檢視、單鍵轉 `reviewed`、多選合併同店分刷明細、批次篩選，以及 JSON / UTF-8 CSV 匯出匯入。

## 本機開發

```bash
npm install
npm run dev
```

## 部署至 GitHub + Cloudflare Pages

1. 將此目錄推送至 GitHub Repository。
2. 在 Cloudflare Pages 建立專案並連結該 Repository：
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. `public/_headers` 與 `public/_redirects` 已內建 Service Worker `no-cache` 標頭與 SPA 路由回退規則。
