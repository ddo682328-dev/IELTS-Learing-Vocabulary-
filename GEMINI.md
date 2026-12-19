# IELTS Learning Vocabulary — Project Rules (`GEMINI.md`)

> Tài liệu quy tắc kiến trúc và vận hành bắt buộc cho mọi tác vụ phát triển, sửa lỗi và nâng cấp dự án **IELTS Learning Vocabulary**.

---

## 1. Thông tin & Môi trường Dự án
- **Repository**: `https://github.com/ddo682328-dev/IELTS-Learing-Vocabulary-`
- **Production URL (Vercel)**: `https://ielts-learing-vocabulary.vercel.app`
- **Stack**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Framer Motion + Firebase Auth/Firestore + `@google/genai` + VitePWA.
- **Môi trường phát triển local**: Biến môi trường đặt tại `.env.local` (đã bị `.gitignore` bỏ qua, **tuyệt đối không commit hoặc in lộ API key**):
  - `VITE_GEMINI_API_KEY`: API key Gemini dùng trực tiếp phía trình duyệt.
  - `VITE_GEMINI_LIVE_MODEL`: mặc định `gemini-4-live`.

---

## 2. Quy tắc Kiến trúc BẮT BUỘC (Tuyệt đối không phá vỡ)
1. **100% Client-Side AI (Static Vite SPA)**:
   - KHÔNG tạo hoặc chuyển các cuộc gọi Gemini API về backend server (`server.ts` / Express).
   - Mọi lệnh gọi AI văn bản và WebSocket Live API (`BidiGenerateContent`) phải chạy hoàn toàn ở phía trình duyệt thông qua `@google/genai` và `import.meta.env.VITE_GEMINI_API_KEY`.
2. **Bảo toàn cấu hình Firebase**:
   - KHÔNG ghi đè, xóa hoặc làm sai lệch cấu hình trong `firebase-applet-config.json` (`projectId: gen-lang-client-0723129833`, `firestoreDatabaseId: ai-studio-4527dcdf-12e1-4fdb-8c34-4915016d6e1e`).
3. **Cố định tên Model Gemini**:
   - **Live Voice API (`BidiGenerateContent`)**: luôn giữ `gemini-4-live` (tại `src/lib/geminiLive.ts`).
   - **Xử lý văn bản / đánh giá sau phiên**: luôn giữ `gemini-3.5-flash-lite` (tại `src/services/gemini.ts`).
4. **Bảo mật API Key phía client**:
   - Không hardcode API key trong source code, không log giá trị key ra console/terminal.
   - Đảm bảo key trên Google Cloud Console được giới hạn HTTP Referrer cho domain production Vercel và `localhost`.
5. **PWA & Triển khai**:
   - Giữ nguyên cấu hình PWA (`manifest.json`, icons, `vite-plugin-pwa`).
   - Vercel tự động triển khai từ nhánh `main`.

---

## 3. Quy chuẩn Kiểm thử & Triển khai
- Trước **mỗi lần `git push` lên `main`**, **BẮT BUỘC** chạy kiểm tra:
  1. TypeScript check: `npm run lint` (`tsc --noEmit`)
  2. Production build: `npm run build` (`vite build`)
- *(Lưu ý trên Termux/Node v26)*: Nếu `npm run` gặp lỗi shebang `#!/usr/bin/env node`, chạy trực tiếp qua `node ./node_modules/typescript/bin/tsc --noEmit` và `node ./node_modules/vite/bin/vite.js build`.
- Không tự ý commit `node_modules/`, `.env.local` hoặc dữ liệu nhạy cảm.

---

## 4. Định hướng Sản phẩm & Chất lượng Live Voice (`gemini-4-live`)
- Mục tiêu cốt lõi: Giúp người học IELTS ghi nhớ sâu collocations/chunks và luyện **phản xạ nói tự nhiên** trong tình huống thực tế với `gemini-4-live`.
- Quy tắc xử lý Live API:
  - Chỉ tính hoàn thành mission / cộng SRS khi `mark_target_word_used` trả về `isNatural === true`. Nếu `isNatural === false`, hiển thị nhắc nhở nhẹ để người học diễn đạt lại tự nhiên hơn.
  - Đo độ trễ phản xạ từ lúc AI kết thúc phát âm thanh đến delta `inputTranscription` đầu tiên của người học (không tính độ trễ gọi tool của AI).
  - Ưu tiên `AudioWorkletNode` (kèm fallback `ScriptProcessorNode`) cho mic capture 16kHz và `AnalyserNode` trên output audio để sóng âm bám sát giọng nói thực tế.
  - Bảo toàn transcript và danh sách mission đã đạt khi người học đổi giọng đọc giữa phiên.
