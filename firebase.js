
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";

import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// Firebaseの設定
const firebaseConfig = {
    apiKey: "AIzaSyDh-IIck5WIIwkBITWcjLiK7HN_tiJvBvM",
    authDomain: "mysterygame-ea0e6.firebaseapp.com",
    projectId: "mysterygame-ea0e6",
    storageBucket: "mysterygame-ea0e6.firebasestorage.app",
    messagingSenderId: "403223537795",
    appId: "1:403223537795:web:3713c02a55b66fc5c753b6"
};

// Firebaseを初期化
const app = initializeApp(firebaseConfig);

// ログイン機能
const auth = getAuth(app);

// データベース
const db = getFirestore(app);

// 他のファイルから使えるようにする
export { app, auth, db };
