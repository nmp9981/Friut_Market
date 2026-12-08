import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 개발 중에는 Vite(5173)가 socket.io 요청을 게임 서버(3001)로 넘긴다.
// 같은 와이파이의 휴대폰은 http://<이 PC의 IP>:5173 으로 접속한다.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/socket.io': { target: 'http://localhost:3001', ws: true },
    },
  },
});
