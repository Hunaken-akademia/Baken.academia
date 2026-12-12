import type { MetadataRoute } from "next";
// ホーム画面に追加したときの名前とアイコン。iPhone はホーム画面に追加した REIN だけがプッシュ通知を受け取れる（Apple の決まり）。
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "REIN｜馬券アカデミア", short_name: "REIN", start_url: "/", scope: "/", display: "standalone",
    background_color: "#07111f", theme_color: "#07111f", lang: "ja",
    icons: [
      { src: "/rein-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/rein-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
