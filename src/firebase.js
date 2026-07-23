import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyBJgjlWIl5YxZktz4IweVdWrKnRecsk0oo",
  authDomain: "assam-tea-leaf.firebaseapp.com",
  databaseURL: "https://assam-tea-leaf-default-rtdb.firebaseio.com",
  projectId: "assam-tea-leaf",
  storageBucket: "assam-tea-leaf.firebasestorage.app",
  messagingSenderId: "776530816012",
  appId: "1:776530816012:web:2315158943bafc91351229",
  measurementId: "G-66HF4R00KR"
};

const app = initializeApp(firebaseConfig);
export const rtdb = getDatabase(app);
