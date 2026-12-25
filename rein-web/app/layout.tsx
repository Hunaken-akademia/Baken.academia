import { ReinSupportChat } from "@/components/rein-support-chat";
import { FontScaleBoot } from "@/components/rein-menu";
import { ReinPushSettings } from "@/components/rein-push";
import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata:Metadata={title:"REIN｜馬券アカデミア",description:"馬場・展開・能力・人気を補正して全頭評価と買い目を生成する競馬予想ツール",icons:{icon:"/favicon.svg",shortcut:"/favicon.svg",apple:"/rein-icon-180.png"},appleWebApp:{capable:true,title:"REIN",statusBarStyle:"default"}};
export const viewport:Viewport={themeColor:"#f5f1e6"};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>){return <html lang="ja"><body className="antialiased"><FontScaleBoot /><ReinSupportChat /><ReinPushSettings />{children}</body></html>}
