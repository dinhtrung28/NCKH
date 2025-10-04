import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Gauge, Home as HomeIcon, Lightbulb, HeartPulse, FileText, LogIn, UserPlus, LogOut, Eye, EyeOff, Send, Clock, Droplet, Utensils, Zap, Megaphone, Menu, X
} from 'lucide-react';

// --- FIREBASE IMPORTS AND SETUP (Replaces localStorage) ---
// Đã sửa lỗi: Sử dụng cách nhập dựa trên tên gói (package name) để tương thích với môi trường biên dịch React.
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, onSnapshot, collection, query, where, getDocs } from 'firebase/firestore';


// Global context variables provided by the environment
// KHẮC PHỤC LỖI: Thay thế các biến toàn cục không tồn tại trong create-react-app bằng các giá trị mẫu.
// CHÚ Ý: BẠN PHẢI THAY THẾ 'YOUR_ACTUAL_FIREBASE_CONFIG' bằng cấu hình thực của bạn (apiKey, authDomain, projectId,...)
const FIREBASE_PLACEHOLDER_CONFIG = {
  // Thay thế các giá trị này bằng cấu hình Firebase Project của bạn
  apiKey: "YOUR_API_KEY_HERE", 
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "...",
  appId: "..."
};
const firebaseConfig = FIREBASE_PLACEHOLDER_CONFIG;
const initialAuthToken = null; // Bỏ qua token nếu không sử dụng Firebase Custom Authentication
const appId = 'decibel-detector-app-local'; // Đặt một ID ứng dụng cố định cho dữ liệu cục bộ

// --- AUTH UTILITIES ---

let app, auth, db;
const initializeFirebase = () => {
  if (!app) {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    // Optional: setLogLevel('debug'); // Bỏ ghi chú để gỡ lỗi Firestore
  }
};

// Authentication status and profile state management
const useAuth = () => {
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [userId, setUserId] = useState(null);
  const [userProfile, setUserProfile] = useState(null);

  useEffect(() => {
    initializeFirebase();
    const handleAuth = async () => {
      try {
        if (initialAuthToken) {
          // LƯU Ý: Nếu chạy cục bộ, `initialAuthToken` sẽ là null
          await signInWithCustomToken(auth, initialAuthToken);
        } else {
          await signInAnonymously(auth);
        }
      } catch (error) {
        console.error("Firebase sign-in failed:", error);
        // Fallback to anonymous sign-in if custom token fails
        try {
          await signInAnonymously(auth);
        } catch (anonError) {
          console.error("Anonymous sign-in failed:", anonError);
        }
      }
    };

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setUserId(user.uid);
      } else {
        // Nếu không có người dùng, tạo ID ngẫu nhiên cho mục đích truy cập Firestore
        setUserId(crypto.randomUUID()); 
      }
      setIsAuthReady(true);
    });

    handleAuth();
    return () => unsubscribe();
  }, []);

  // Fetch user profile based on UID
  useEffect(() => {
    if (db && userId && isAuthReady) {
      // Đường dẫn quy tắc bảo mật cho dữ liệu người dùng riêng tư
      const docPath = `artifacts/${appId}/users/${userId}/profiles/userProfile`;
      const profileRef = doc(db, docPath);

      const unsubscribe = onSnapshot(profileRef, (docSnap) => {
        if (docSnap.exists()) {
          setUserProfile(docSnap.data());
        } else {
          setUserProfile(null);
        }
      }, (error) => {
        console.error("Error listening to profile:", error);
        setUserProfile(null);
      });

      return () => unsubscribe();
    }
  }, [userId, isAuthReady]);

  return { isAuthReady, userId, userProfile, db, auth };
};


// --- API Call Utility for Gemini Chatbot ---

/**
 * Gọi API Gemini để tạo văn bản với tính năng tìm kiếm của Google.
 */
async function generateGeminiContent(prompt, history) {
  const systemPrompt = "Bạn là một AI chuyên gia, thân thiện về Bảo vệ Tai và Phòng ngừa Tiếng ồn. Mục đích của bạn là cung cấp lời khuyên hữu ích, chi tiết và có thể hành động được bằng tiếng Việt về nguy cơ tiếng ồn lớn, sức khỏe thính giác và các giải pháp an toàn. Giữ phản hồi ngắn gọn và tập trung.";
  const apiKey = ""; // Canvas sẽ cung cấp nếu để trống
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${apiKey}`;

  // Định dạng lịch sử trò chuyện cho payload API
  const contents = [
    ...history.map(msg => ({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{ text: msg.text }]
    })),
    { role: 'user', parts: [{ text: prompt }] }
  ];

  const payload = {
    contents: contents,
    tools: [{ "google_search": {} }],
    systemInstruction: { parts: [{ text: systemPrompt }] },
    config: {
        // Ngăn phản hồi quá dài
        maxOutputTokens: 2048,
        temperature: 0.7
    }
  };

  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
        const errorBody = await response.json();
        throw new Error(`API Error: ${response.status} - ${JSON.stringify(errorBody)}`);
    }

    const result = await response.json();
    const candidate = result.candidates?.[0];

    if (candidate && candidate.content?.parts?.[0]?.text) {
      const text = candidate.content.parts[0].text;
      return { text };
    }
    return { text: "Xin lỗi, tôi không thể tạo phản hồi lúc này. Vui lòng thử lại." };

  } catch (error) {
    console.error("Error communicating with Gemini API:", error);
    return { text: "Xin lỗi, có lỗi xảy ra khi kết nối với AI. Vui lòng kiểm tra lại kết nối của bạn." };
  }
}

// --- Component: Sidebar ---

const Sidebar = ({ children, currentPage, setPage, userProfile, handleLogout }) => {
  const [collapsed, setCollapsed] = useState(true); // Default collapsed on mobile
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showText, setShowText] = useState(false); // Text hidden by default

  const linkClass = "flex items-center px-4 py-3 rounded-lg transition duration-200 font-semibold";
  const activeClass = "bg-gradient-to-r from-teal-500 to-cyan-600 text-white shadow-md";

  // Logic cho việc hiện/ẩn chữ khi collapsed (chỉ áp dụng cho Desktop)
  useEffect(() => {
    if (window.innerWidth >= 768) {
        if (collapsed) {
            setShowText(false);
        } else {
            const timer = setTimeout(() => setShowText(true), 400);
            return () => clearTimeout(timer);
        }
    } else {
        setShowText(true); // Luôn hiện text trên mobile
    }
  }, [collapsed]);

  const handlePageClick = (path) => {
    setPage(path);
    if (window.innerWidth < 768) {
        setIsMobileMenuOpen(false); // Đóng menu sau khi chọn trên mobile
    }
  };


  const AnimatedText = ({ children }) => {
    // Luôn hiện text trên mobile
    if (window.innerWidth < 768 || isMobileMenuOpen) {
        return <span className="ml-3 whitespace-nowrap">{children}</span>;
    }

    // Hiệu ứng transition cho Desktop
    return (
        <span
          className={`ml-3 whitespace-nowrap transition-all duration-500 ease-in-out 
            ${collapsed ? "opacity-0 translate-y-2 w-0" : "opacity-100 translate-y-0 w-auto"}`}
        >
          {children}
        </span>
      );
  };
  
  // Thay thế cho alert/modal tùy chỉnh (không được dùng window.alert)
  const showCustomAlert = (message) => {
    const modal = document.getElementById('custom-alert-modal');
    if (modal) {
        document.getElementById('alert-message').textContent = message;
        modal.classList.remove('hidden');
        setTimeout(() => modal.classList.add('hidden'), 3000); // Tự động ẩn sau 3s
    }
  };


  const handleLogoutClick = () => {
    handleLogout();
    showCustomAlert("Bạn đã đăng xuất thành công!");
    setCollapsed(true);
    setIsMobileMenuOpen(false);
  };

  const navItems = [
    { path: 'project', label: 'TRANG CHỦ', Icon: HomeIcon }, // Đã đổi tên
    { path: 'decibel-meter', label: 'ĐỒNG HỒ DECIBEL', Icon: Gauge },
    { path: 'solutions', label: 'BIỆN PHÁP (Chatbot)', Icon: Lightbulb },
    { path: 'healthcare', label: 'SỨC KHOẺ', Icon: HeartPulse },
    { path: 'policy', label: 'CHÍNH SÁCH', Icon: FileText },
  ];

  // Logic Sidebar (Desktop)
  const desktopSidebar = (
    <div
      className={`hidden md:flex fixed top-0 left-0 h-screen bg-gray-800 text-gray-200 shadow-lg flex-col justify-between transition-all duration-500 ease-in-out z-40
        ${collapsed ? "w-20" : "w-64"}`}
    >
      {/* Top Section */}
      <div>
        <div className="p-4 border-b border-gray-700 flex items-center justify-between">
          {/* Title */}
          <h2
            className={`text-xl font-bold text-teal-400 transform transition-all duration-500 
              ${!collapsed ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"}`}
          >
            Menu
          </h2>
          {/* Toggle button */}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="flex items-center justify-center w-8 h-8 md:w-12 md:h-12 rounded-lg bg-gray-700 hover:bg-gray-600 transition-colors"
          >
            {collapsed ? <Eye size={24} /> : <EyeOff size={24} />}
          </button>
        </div>

        <ul className="p-4 space-y-2">
          {navItems.map(({ path, label, Icon }) => (
            <li key={path}>
              <button
                onClick={() => handlePageClick(path)}
                className={`${linkClass} w-full ${
                  currentPage === path ? activeClass : "hover:bg-gray-700 text-gray-300"
                }`}
              >
                <span className="w-6 flex justify-center">
                  <Icon size={22} />
                </span>
                <AnimatedText>{label}</AnimatedText>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Bottom Section */}
      <div className="p-4 border-t border-gray-700">
        {!userProfile ? (
          <div className="space-y-2">
            <button
              onClick={() => handlePageClick('login')}
              className="flex items-center justify-center gap-3 bg-gradient-to-r from-teal-500 to-cyan-600 text-white py-2 rounded-lg hover:from-teal-600 hover:to-cyan-700 shadow-md w-full"
            >
              <LogIn size={22} />
              <AnimatedText>ĐĂNG NHẬP</AnimatedText>
            </button>
            <button
              onClick={() => handlePageClick('signup')}
              className="flex items-center justify-center gap-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white py-2 rounded-lg hover:from-green-600 hover:to-emerald-700 shadow-md w-full"
            >
              <UserPlus size={22} />
              <AnimatedText>ĐĂNG KÝ</AnimatedText>
            </button>
          </div>
        ) : (
          <div className="flex flex-col space-y-2">
            <span
              className={`block text-gray-300 font-semibold text-center transition-all duration-500 truncate
                ${collapsed ? "opacity-0 translate-y-2" : "opacity-100 translate-y-0"}`}
              title={`Xin chào, ${userProfile.name}`}
            >
              Xin chào, {userProfile.name} 👋
            </span>
            <button
              onClick={handleLogoutClick}
              className="flex items-center justify-center gap-3 bg-red-600 text-white py-2 rounded-lg hover:bg-red-700 shadow-md"
            >
              <LogOut size={22} />
              <AnimatedText>Đăng Xuất</AnimatedText>
            </button>
          </div>
        )}
      </div>
    </div>
  );

  // Logic Header/Menu (Mobile)
  const mobileHeader = (
    <div className="md:hidden sticky top-0 bg-gray-900 border-b border-gray-700 z-50 p-4 flex justify-between items-center shadow-lg">
        <h1 className="text-xl font-bold text-teal-400">
            {navItems.find(item => item.path === currentPage)?.label || "Ứng dụng"}
        </h1>
        <button
            onClick={() => setIsMobileMenuOpen(true)}
            className="p-2 rounded-lg bg-gray-800 text-gray-200 hover:bg-gray-700"
        >
            <Menu size={24} />
        </button>
    </div>
  );

  const mobileMenu = (
    <div className={`fixed inset-0 z-[99] bg-gray-900/95 backdrop-blur-sm transition-opacity duration-300 ${isMobileMenuOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}>
        <div className={`fixed top-0 left-0 h-full bg-gray-800 w-64 shadow-2xl transition-transform duration-300 ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
            <div className="p-4 border-b border-gray-700 flex justify-between items-center">
                <h2 className="text-2xl font-bold text-teal-400">Menu</h2>
                <button
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="p-2 rounded-full bg-gray-700 hover:bg-gray-600 text-white"
                >
                    <X size={24} />
                </button>
            </div>
            <ul className="p-4 space-y-2">
                {navItems.map(({ path, label, Icon }) => (
                    <li key={path}>
                        <button
                            onClick={() => handlePageClick(path)}
                            className={`${linkClass} w-full ${
                              currentPage === path ? activeClass : "hover:bg-gray-700 text-gray-300"
                            }`}
                        >
                            <span className="w-6 flex justify-center"><Icon size={22} /></span>
                            <span className="ml-3">{label}</span>
                        </button>
                    </li>
                ))}
            </ul>
            <div className="p-4 border-t border-gray-700 absolute bottom-0 w-full">
                {!userProfile ? (
                    <div className="space-y-2">
                        <button
                            onClick={() => handlePageClick('login')}
                            className="flex items-center justify-center gap-3 bg-teal-500 text-white py-3 rounded-lg w-full"
                        >
                            <LogIn size={22} /> ĐĂNG NHẬP
                        </button>
                        <button
                            onClick={() => handlePageClick('signup')}
                            className="flex items-center justify-center gap-3 bg-green-500 text-white py-3 rounded-lg w-full"
                        >
                            <UserPlus size={22} /> ĐĂNG KÝ
                        </button>
                    </div>
                ) : (
                    <div className="flex flex-col space-y-2">
                        <span className="block text-gray-300 font-semibold text-center truncate">
                            Xin chào, {userProfile.name} 👋
                        </span>
                        <button
                            onClick={handleLogoutClick}
                            className="flex items-center justify-center gap-3 bg-red-600 text-white py-3 rounded-lg hover:bg-red-700 w-full"
                        >
                            <LogOut size={22} /> Đăng Xuất
                        </button>
                    </div>
                )}
            </div>
        </div>
    </div>
  );


  return (
    <div className="flex">
      {/* Custom Alert Modal */}
        <div id="custom-alert-modal" className="hidden fixed top-4 right-4 z-[9999] p-4 bg-teal-500 text-white rounded-lg shadow-xl transition-opacity duration-300">
            <p id="alert-message" className="font-semibold"></p>
        </div>

      {/* Desktop Sidebar */}
      {desktopSidebar}

      {/* Mobile Header & Menu */}
      {mobileHeader}
      {mobileMenu}

      {/* Main Content */}
      <div
        className={`flex-1 min-h-screen text-gray-100 transition-all duration-500 bg-gray-900 
          ${window.innerWidth >= 768 ? (collapsed ? "md:ml-20" : "md:ml-64") : "ml-0 pt-0"}`}
      >
        <div className="p-4 md:p-6">{children}</div>
      </div>
    </div>
  );
};

// --- Page Component: Project Overview (TRANG CHỦ) ---

const ProjectOverview = () => {
    return (
        <div className="min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-48px)] bg-gray-900 text-gray-100 flex items-center justify-center p-4 font-sans">
            <div className="w-full max-w-4xl mx-auto bg-gray-800 p-6 md:p-8 rounded-3xl shadow-2xl transform transition-all border-t-4 border-teal-500">
                <h1 className="text-4xl md:text-5xl font-extrabold text-center mb-4 md:mb-6 text-transparent bg-clip-text bg-gradient-to-r from-teal-400 to-cyan-500">
                    TRANG CHỦ (DỰ ÁN)
                </h1>
                <p className="text-center text-md md:text-xl text-gray-400 mb-6 md:mb-8">
                    Chung tay vì một môi trường sống yên tĩnh và an toàn cho thính giác của cộng đồng.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 text-center">
                    <div className="bg-gray-700 p-6 rounded-xl shadow-lg hover:shadow-teal-500/30 transition duration-300">
                        <Gauge size={40} className="mx-auto text-teal-400 mb-3" />
                        <h3 className="text-xl font-bold mb-2 text-white">Đo Lường</h3>
                        <p className="text-sm text-gray-300">Sử dụng công cụ đo decibel thời gian thực để nhận biết mức độ tiếng ồn xung quanh bạn.</p>
                    </div>
                    <div className="bg-gray-700 p-6 rounded-xl shadow-lg hover:shadow-cyan-500/30 transition duration-300">
                        <Lightbulb size={40} className="mx-auto text-cyan-400 mb-3" />
                        <h3 className="text-xl font-bold mb-2 text-white">Giải Pháp AI</h3>
                        <p className="text-sm text-gray-300">Tham vấn với Chatbot Gemini để nhận được lời khuyên cá nhân hóa về bảo vệ tai.</p>
                    </div>
                    <div className="bg-gray-700 p-6 rounded-xl shadow-lg hover:shadow-green-500/30 transition duration-300">
                        <HeartPulse size={40} className="mx-auto text-green-400 mb-3" />
                        <h3 className="text-xl font-bold mb-2 text-white">Sức Khỏe</h3>
                        <p className="text-sm text-gray-300">Tìm hiểu về tác động của tiếng ồn đối với thính giác và sức khỏe tổng thể.</p>
                    </div>
                </div>

                <div className="mt-8 md:mt-10 text-center">
                    <h2 className="text-2xl md:text-3xl font-bold mb-4 text-teal-300">Mục Tiêu Của Chúng Tôi</h2>
                    <p className="text-md text-gray-300 max-w-2xl mx-auto">
                        Cung cấp công cụ và kiến thức cần thiết để mọi người có thể chủ động quản lý môi trường âm thanh của mình, giảm thiểu nguy cơ mất thính lực và cải thiện chất lượng cuộc sống.
                    </p>
                </div>
            </div>
        </div>
    );
};

// --- Page Component: Decibel Meter (New Separate Page) ---

const DecibelMeter = ({ setPage }) => {
  const [isRunning, setIsRunning] = useState(false);
  const [dB, setDb] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [showWarning, setShowWarning] = useState(false);

  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const sourceRef = useRef(null);
  const dataRef = useRef(null);
  const rafRef = useRef(null);
  const streamRef = useRef(null);
  const highNoiseTimerRef = useRef(null);

  const smoothedDbRef = useRef(0);
  const SMOOTHING_FACTOR = 0.10;

  function computeDecibel(buf) {
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(buf[i]) || 0;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / buf.length);
    const safe = Math.max(rms, 1e-12);
    // Tính toán dB tương đối (dBFS)
    const dbfs = 20 * Math.log10(safe);
    // Điều chỉnh giá trị cho UI (giả định 100 dBFS = 0 dB)
    return Math.max(0, Math.min(120, 100 + dbfs));
  }

  const loop = useCallback(() => {
    const analyser = analyserRef.current;
    const buf = dataRef.current;
    if (!analyser || !buf) return;

    analyser.getFloatTimeDomainData(buf);
    const decibel = computeDecibel(buf);

    // Làm mượt giá trị decibel
    smoothedDbRef.current =
      (decibel * SMOOTHING_FACTOR) + (smoothedDbRef.current * (1 - SMOOTHING_FACTOR));
    setDb(smoothedDbRef.current);

    rafRef.current = requestAnimationFrame(loop);
  }, []);

  const start = async () => {
    if (isRunning) return;
    setErrorMessage("");
    setShowWarning(false);
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      await ctx.resume();

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;

      const buffer = new Float32Array(analyser.fftSize);
      source.connect(analyser);

      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      sourceRef.current = source;
      dataRef.current = buffer;
      streamRef.current = stream;

      setIsRunning(true);
      loop();
    } catch (e) {
      console.error("Microphone access error:", e);
      setErrorMessage("Không thể truy cập microphone. Vui lòng cấp quyền micro để sử dụng ứng dụng này.");
    }
  };

  const stop = useCallback(() => {
    if (!isRunning) return;
    cancelAnimationFrame(rafRef.current);
    clearTimeout(highNoiseTimerRef.current);

    if (sourceRef.current) sourceRef.current.disconnect();
    if (audioCtxRef.current) audioCtxRef.current.close().catch(console.error);
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());

    audioCtxRef.current = null;
    analyserRef.current = null;
    sourceRef.current = null;
    dataRef.current = null;
    streamRef.current = null;
    highNoiseTimerRef.current = null;

    setIsRunning(false);
  }, [isRunning]);

  useEffect(() => {
    return () => stop();
  }, [stop]);

  // Kiểm tra cảnh báo tiếng ồn
  useEffect(() => {
    if (isRunning) {
      if (dB >= 80 && highNoiseTimerRef.current === null) {
        // Bắt đầu đếm ngược 30 giây
        highNoiseTimerRef.current = setTimeout(() => {
          setShowWarning(true);
        }, 30000); 
      } else if (dB < 80 && highNoiseTimerRef.current !== null) {
        // Hủy đếm ngược nếu tiếng ồn giảm
        clearTimeout(highNoiseTimerRef.current);
        highNoiseTimerRef.current = null;
      }
    }
  }, [dB, isRunning]);

  const meterColor = dB >= 100 ? "text-red-500" : (dB >= 80 ? "text-yellow-400" : "text-green-500");
  const meterStroke = dB >= 100 ? "#ef4444" : (dB >= 80 ? "#facc15" : "#22c55e");
  
  const radius = 90;
  const circumference = 2 * Math.PI * radius;
  // Tính offset dựa trên giá trị dB (giới hạn 120 dB)
  const offset = circumference - (Math.min(dB, 120) / 120) * circumference;

  const handleWarningAction = (page) => {
    setShowWarning(false);
    setPage(page);
  }

  return (
    <div className="min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-48px)] bg-gray-900 text-gray-100 flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-lg mx-auto bg-gray-800 p-6 md:p-8 rounded-3xl shadow-2xl transform transition-all">
        <h1 className="text-3xl md:text-5xl font-extrabold text-center mb-4 text-transparent bg-clip-text bg-gradient-to-r from-teal-400 to-cyan-500">
          ĐỒNG HỒ ĐO DECIBEL
        </h1>
        <p className="text-center text-gray-400 mb-8 text-md md:text-lg">
          Sử dụng microphone để đo mức độ âm thanh xung quanh
        </p>

        {errorMessage && (
          <div className="bg-red-500 text-white p-4 rounded-xl mb-6 shadow-lg text-center font-semibold text-sm md:text-base">
            {errorMessage}
          </div>
        )}
        
        <div className="flex items-center justify-center mb-8">
          <div className="relative w-[180px] h-[180px] md:w-[200px] md:h-[200px]">
            <svg className="w-full h-full transform -rotate-90" viewBox="0 0 200 200">
              {/* Vòng tròn nền */}
              <circle
                className="text-gray-700 transition-colors duration-300"
                strokeWidth="15"
                stroke="currentColor"
                fill="transparent"
                r={radius}
                cx="100"
                cy="100"
              />
              {/* Vòng tròn tiến trình */}
              <circle
                className="transition-colors duration-300"
                strokeWidth="15"
                stroke={meterStroke}
                fill="transparent"
                r={radius}
                cx="100"
                cy="100"
                style={{
                  strokeDasharray: circumference,
                  strokeDashoffset: offset,
                }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={`font-mono font-bold text-5xl md:text-6xl ${meterColor}`}>
                {Math.round(dB)}
              </span>
              <span className="text-lg md:text-xl text-gray-400 font-semibold mt-1">
                dB
              </span>
            </div>
          </div>
        </div>
        
        <div className="flex justify-center space-x-4">
          {!isRunning ? (
            <button
              onClick={start}
              className="px-6 md:px-8 py-3 rounded-full bg-gradient-to-r from-teal-500 to-cyan-600 text-white font-bold text-md md:text-lg shadow-lg hover:from-teal-600 hover:to-cyan-700 transition-all transform hover:scale-105"
            >
              BẮT ĐẦU
            </button>
          ) : (
            <button
            onClick={stop}
            className="px-6 md:px-8 py-3 rounded-full bg-red-600 text-white font-bold text-md md:text-lg shadow-lg hover:bg-red-700 transition-all transform hover:scale-105"
          >
            DỪNG LẠI
          </button>
          
          )}
        </div>
      </div>

      {/* Warning Modal */}
      {showWarning && (
        <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 p-6 rounded-2xl shadow-2xl max-w-sm w-full text-center border-2 border-yellow-500">
            <h2 className="text-2xl font-bold mb-4 text-yellow-400">CẢNH BÁO!</h2>
            <p className="mb-6 text-md text-gray-200">
              Âm thanh trên 80 Decibels sẽ gây ảnh hưởng không tốt đến tai của bạn!
            </p>
            <div className="flex justify-center space-x-4">
              <button
                onClick={() => setShowWarning(false)}
                className="px-6 py-2 rounded-full bg-gray-600 text-gray-200 font-bold shadow-lg hover:bg-gray-700 transition-all transform hover:scale-105"
              >
                Đóng
              </button>
              <button
                onClick={() => handleWarningAction('solutions')}
                className="px-6 py-2 rounded-full bg-gradient-to-r from-teal-500 to-cyan-600 text-white font-bold shadow-lg hover:from-teal-600 hover:to-cyan-700 transition-all transform hover:scale-105"
              >
                Biện pháp
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// --- Page Component: Solutions (Chatbot) ---

const Solutions = ({ db, userId }) => {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const chatEndRef = useRef(null);

  // Cuộn xuống cuối khi tin nhắn cập nhật
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Tải và đăng ký lịch sử trò chuyện từ Firestore (dữ liệu riêng tư)
  useEffect(() => {
    if (db && userId) {
        // Đường dẫn: /artifacts/{appId}/users/{userId}/chatHistory/mainChat
        const historyPath = `artifacts/${appId}/users/${userId}/chatHistory/mainChat`;
        const chatRef = doc(db, historyPath);

        const unsubscribe = onSnapshot(chatRef, (docSnap) => {
            if (docSnap.exists() && docSnap.data().history) {
                setMessages(docSnap.data().history);
            } else {
                setMessages([]);
            }
        }, (error) => {
            console.error("Error listening to chat history:", error);
        });

        return () => unsubscribe();
    }
  }, [db, userId]);

  // Lưu lịch sử trò chuyện vào Firestore
  const saveChatHistory = async (newHistory) => {
    if (!db || !userId) return;

    const historyPath = `artifacts/${appId}/users/${userId}/chatHistory/mainChat`;
    const chatRef = doc(db, historyPath);

    const MAX_RETRIES = 5;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            await setDoc(chatRef, { history: newHistory, timestamp: Date.now() });
            return; // Thành công
        } catch (e) {
            console.error(`Attempt ${attempt + 1}: Failed to save chat history.`, e);
            if (attempt === MAX_RETRIES - 1) {
                console.error("Failed to save chat history after maximum retries.");
                return; 
            }
            // Quay lại theo hàm mũ
            await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 1000));
        }
    }
  };


  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    const userMessage = { role: "user", text: input.trim() };
    const newHistory = [...messages, userMessage];
    
    // Cập nhật giao diện người dùng
    setMessages(newHistory);
    saveChatHistory(newHistory);
    setInput("");
    setIsLoading(true);

    // Gọi API Gemini
    const response = await generateGeminiContent(input.trim(), messages);
    
    const aiMessage = { role: "model", text: response.text };
    const finalHistory = [...newHistory, aiMessage];
    
    setMessages(finalHistory);
    saveChatHistory(finalHistory);
    setIsLoading(false);
  };

  const MessageBubble = ({ message }) => {
    const isUser = message.role === "user";
    return (
      <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-3 md:mb-4`}>
        <div
          className={`max-w-[80%] md:max-w-[70%] p-3 rounded-xl shadow-md text-sm md:text-base ${
            isUser
              ? 'bg-cyan-600 text-white rounded-br-none'
              : 'bg-gray-700 text-gray-100 rounded-tl-none'
          }`}
        >
          <p className="whitespace-pre-wrap">{message.text}</p>
        </div>
      </div>
    );
  };

  return (
    <div className="relative min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-48px)] bg-gray-900 text-white flex flex-col p-2 md:p-8">
      {/* Title Section */}
      <div className="text-center max-w-4xl mx-auto mb-4 md:mb-6">
        <h1 className="text-3xl md:text-4xl font-bold mb-1 text-teal-400">
          Biện pháp chống tiếng ồn
        </h1>
        <p className="text-md text-gray-400">
          Trò chuyện với AI để biết thêm lời khuyên bảo vệ tai!
        </p>
      </div>

      {/* Chat Area */}
      <div className="flex-1 overflow-y-auto bg-gray-800 p-4 rounded-2xl shadow-xl mb-4 max-w-4xl w-full mx-auto" style={{ height: 'calc(100vh - 220px)' }}>
        {messages.length === 0 && !isLoading ? (
            <div className="flex flex-col items-center justify-center h-full text-gray-500">
                <Lightbulb size={40} className="mb-4 text-teal-500 animate-pulse"/>
                <p className="text-md text-center">Chào mừng! Hãy hỏi tôi về an toàn tiếng ồn, nút bịt tai, hoặc bất kỳ lời khuyên nào về sức khỏe thính giác!</p>
            </div>
        ) : (
            messages.map((msg, index) => (
                <MessageBubble key={index} message={msg} />
            ))
        )}

        {isLoading && (
            <div className="flex justify-start mb-4">
                <div className="max-w-3/4 p-3 rounded-xl shadow-md bg-gray-700 text-gray-100 rounded-tl-none">
                    <div className="flex items-center space-x-2">
                        <div className="h-2 w-2 bg-teal-400 rounded-full animate-bounce delay-100"></div>
                        <div className="h-2 w-2 bg-teal-400 rounded-full animate-bounce delay-200"></div>
                        <div className="h-2 w-2 bg-teal-400 rounded-full animate-bounce delay-300"></div>
                    </div>
                </div>
            </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Input Form */}
      <form onSubmit={handleSendMessage} className="flex max-w-4xl w-full mx-auto">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Nhập câu hỏi của bạn..."
          className="flex-1 p-3 text-sm md:text-base rounded-l-full bg-gray-700 text-white border border-gray-600 focus:border-teal-500 focus:ring-1 focus:ring-teal-500 outline-none transition duration-200"
          disabled={isLoading || !db}
        />
        <button
          type="submit"
          disabled={isLoading || !input.trim() || !db}
          className={`p-3 rounded-r-full text-white font-bold transition duration-200 shadow-lg flex items-center justify-center w-12 md:w-16
            ${isLoading || !input.trim() || !db
              ? 'bg-gray-600 cursor-not-allowed'
              : 'bg-gradient-to-r from-teal-500 to-cyan-600 hover:from-teal-600 hover:to-cyan-700 transform hover:scale-[1.02]'
            }`}
        >
            {isLoading ? (
                <span className="animate-spin text-sm">...</span>
            ) : (
                <Send size={20} />
            )}
        </button>
      </form>
    </div>
  );
};

// --- Page Component: Healthcare (Sức khoẻ) ---

const Healthcare = () => {
    const Card = ({ title, content, Icon, colorClass }) => (
        <div className="bg-gray-700 p-5 rounded-xl shadow-lg border-b-4 border-l-2 border-r-2 border-gray-600 hover:shadow-teal-500/30 transition duration-300 transform hover:scale-[1.02]">
            <div className="flex items-start mb-3">
                <Icon size={24} className={`${colorClass} mt-1 flex-shrink-0`} />
                <h3 className="text-lg md:text-xl font-bold ml-3 text-white">{title}</h3>
            </div>
            <p className="text-sm text-gray-300 whitespace-pre-line">{content}</p>
        </div>
    );

    const DecibelImpactRow = ({ level, example, duration, impact, colorClass }) => (
        <div className={`grid grid-cols-2 md:grid-cols-4 gap-4 p-3 md:p-4 border-b border-gray-700 items-center text-xs md:text-sm ${colorClass}`}>
            <div className="font-bold text-base md:text-lg">{level}</div>
            <div className="hidden md:block">{example}</div>
            <div className="text-center">{duration}</div>
            <div className="col-span-2 md:col-span-1">{impact}</div>
        </div>
    );

    return (
        <div className="p-2 md:p-8 bg-gray-900 min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-48px)] text-gray-100 max-w-5xl mx-auto">
            <h1 className="text-3xl md:text-4xl font-extrabold text-center mb-8 text-transparent bg-clip-text bg-gradient-to-r from-teal-400 to-cyan-500">
                SỨC KHỎE TỔNG THỂ & THÍNH GIÁC
            </h1>

            {/* Tác Động của Tiếng Ồn (Được ưu tiên lên đầu trang) */}
            <div className="mb-10">
                <h2 className="text-xl md:text-2xl font-bold mb-4 text-red-400 border-b pb-2 border-red-700 flex items-center">
                    <Zap size={20} className="mr-2" />
                    Tác Động của Tiếng Ồn (Nguy Hiểm)
                </h2>

                <div className="bg-gray-800 rounded-xl shadow-2xl overflow-x-auto">
                    {/* Header */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-3 font-bold text-teal-300 bg-gray-700 text-xs md:text-sm uppercase min-w-[400px]">
                        <div>Mức dB</div>
                        <div className="hidden md:block">Ví dụ Âm Thanh</div>
                        <div className="text-center">Giới Hạn</div>
                        <div>Tác Động</div>
                    </div>
                    
                    {/* Rows */}
                    <DecibelImpactRow
                        level="80 dB"
                        example="Giao thông lớn, máy rửa chén."
                        duration="8 Giờ"
                        colorClass="bg-green-800/20"
                        impact="Tổn hại dần dần nếu tiếp xúc kéo dài."
                    />
                    <DecibelImpactRow
                        level="90 dB"
                        example="Máy cắt cỏ."
                        duration="2 Giờ"
                        colorClass="bg-yellow-800/20 text-yellow-300"
                        impact="Tổn thương vĩnh viễn có thể xảy ra sau 2 giờ."
                    />
                    <DecibelImpactRow
                        level="100 dB"
                        example="Hộp đêm ồn ào."
                        duration="15 Phút"
                        colorClass="bg-orange-800/20 text-orange-300"
                        impact="Mất thính lực nghiêm trọng chỉ trong 15 phút."
                    />
                    <DecibelImpactRow
                        level="110+ dB"
                        example="Buổi hòa nhạc rock."
                        duration="Dưới 2 Phút"
                        colorClass="bg-red-800/20 text-red-400"
                        impact="Gây đau đớn và tổn thương vĩnh viễn nhanh chóng."
                    />
                </div>
            </div>

            {/* Khuyến nghị Sức khỏe Tổng thể */}
            <div className="mb-8">
                <h2 className="text-xl md:text-2xl font-bold mb-4 text-teal-400 border-b pb-2 border-teal-700 flex items-center">
                    <HeartPulse size={20} className="mr-2" />
                    Khuyến Nghị Sức Khỏe
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    <Card
                        title="Thời Gian Ngủ"
                        content="Người lớn: 7-9 tiếng mỗi đêm.\nGiúp cơ thể và tai phục hồi, giảm căng thẳng."
                        Icon={Clock}
                        colorClass="text-purple-400"
                    />
                    <Card
                        title="Uống Nước"
                        content="2-3 lít nước mỗi ngày.\nGiữ cho các tế bào thần kinh và thính giác khỏe mạnh."
                        Icon={Droplet}
                        colorClass="text-blue-400"cd
                    />
                    <Card
                        title="Chế Độ Ăn Uống"
                        content="Ưu tiên Magie, Kẽm và Axit Folic.\nBảo vệ chống lại tổn thương tế bào lông tai."
                        Icon={Utensils}
                        colorClass="text-amber-400"
                    />
                </div>
            </div>

            {/* Phân Tích Chế Độ Ăn (Macronutrients) */}
            <div className="mb-4">
                <h2 className="text-xl md:text-2xl font-bold mb-4 text-teal-400 border-b pb-2 border-teal-700 flex items-center">
                    <Utensils size={20} className="mr-2" />
                    Tỷ Lệ Dinh Dưỡng
                </h2>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center text-sm">
                    <div className="bg-cyan-900/50 p-4 rounded-lg shadow-inner">
                        <p className="text-2xl font-extrabold text-cyan-400">45-65%</p>
                        <p className="text-gray-300">Tinh Bột</p>
                    </div>
                    <div className="bg-green-900/50 p-4 rounded-lg shadow-inner">
                        <p className="text-2xl font-extrabold text-green-400">10-35%</p>
                        <p className="text-gray-300">Protein</p>
                    </div>
                    <div className="bg-amber-900/50 p-4 rounded-lg shadow-inner">
                        <p className="text-2xl font-extrabold text-amber-400">20-35%</p>
                        <p className="text-gray-300">Chất Béo</p>
                    </div>
                    <div className="bg-fuchsia-900/50 p-4 rounded-lg shadow-inner">
                        <p className="text-2xl font-extrabold text-fuchsia-400">25g+</p>
                        <p className="text-gray-300">Chất Xơ</p>
                    </div>
                </div>
            </div>
        </div>
    );
};

// --- Page Component: Login/Signup/Policy (Responsive updates applied) ---
// (No structural changes needed for responsiveness other than using Tailwind mobile prefixes)

const Login = ({ setPage, setUserProfile, isAuthReady, db, userId }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!isAuthReady || isLoading) return;
    setError("");
    setIsLoading(true);

    try {
        const q = query(
            collection(db, `artifacts/${appId}/users/${userId}/profiles`), 
            where("email", "==", email)
        );
        
        const querySnapshot = await getDocs(q);

        if (querySnapshot.empty) {
            setError("Email này chưa được đăng ký.");
            setIsLoading(false);
            return;
        }

        const userData = querySnapshot.docs[0].data();
        
        if (userData.password !== password) {
            setError("Mật khẩu không đúng.");
            setIsLoading(false);
            return;
        }
        
        setUserProfile(userData);
        setPage('project');
    } catch (err) {
        console.error("Login error:", err);
        setError("Đã xảy ra lỗi hệ thống trong quá trình đăng nhập.");
    } finally {
        setIsLoading(false);
    }
  };

  return (
    <div className="flex justify-center items-center min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-48px)] bg-gray-900 p-4">
      <form
        onSubmit={handleLogin}
        className="bg-gray-800 shadow-2xl rounded-2xl p-6 md:p-8 w-full max-w-sm border border-teal-500"
      >
        <h2 className="text-2xl md:text-3xl font-extrabold mb-6 text-center text-teal-400">
          Đăng nhập
        </h2>
        {error && <p className="text-red-500 mb-4 text-center text-sm bg-red-900/30 p-2 rounded-lg">{error}</p>}

        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full border-b border-gray-600 p-3 rounded-t-lg mb-4 text-gray-100 placeholder-gray-400 bg-gray-700 focus:border-cyan-500 outline-none text-sm"
          required
        />
        <input
          type="password"
          placeholder="Mật khẩu"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full border-b border-gray-600 p-3 rounded-t-lg mb-6 text-gray-100 placeholder-gray-400 bg-gray-700 focus:border-cyan-500 outline-none text-sm"
          required
        />

        <button
          type="submit"
          disabled={isLoading || !isAuthReady}
          className="w-full bg-gradient-to-r from-teal-500 to-cyan-600 text-white py-3 rounded-full font-bold text-md shadow-xl hover:from-teal-600 hover:to-cyan-700 transition-all transform hover:scale-[1.01] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isLoading ? 'Đang xử lý...' : 'Đăng nhập'}
        </button>
        <p className="mt-4 text-center text-gray-400 text-sm">
          Chưa có tài khoản? <button type="button" onClick={() => setPage('signup')} className="text-teal-400 hover:text-cyan-400 font-semibold">Đăng ký ngay</button>
        </p>
      </form>
    </div>
  );
};

const Signup = ({ setPage, setUserProfile, isAuthReady, db, userId }) => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSignUp = async (e) => {
    e.preventDefault();
    if (!isAuthReady || isLoading) return;
    setError("");
    setIsLoading(true);
    
    try {
        const q = query(
            collection(db, `artifacts/${appId}/users/${userId}/profiles`), 
            where("email", "==", email)
        );
        const querySnapshot = await getDocs(q);

        if (!querySnapshot.empty) {
            setError("Email này đã có tài khoản rồi.");
            setIsLoading(false);
            return;
        }

        const newUserProfile = { 
            name, 
            email, 
            password, 
            createdAt: Date.now() 
        };
        
        const docRef = doc(db, `artifacts/${appId}/users/${userId}/profiles`, 'userProfile');
        
        await setDoc(docRef, newUserProfile);

        setUserProfile(newUserProfile);
        setPage('project');
    } catch (err) {
        console.error("Signup error:", err);
        setError("Đã xảy ra lỗi hệ thống trong quá trình đăng ký.");
    } finally {
        setIsLoading(false);
    }
  };

  return (
    <div className="flex justify-center items-center min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-48px)] bg-gray-900 p-4">
      <form
        onSubmit={handleSignUp}
        className="bg-gray-800 shadow-2xl rounded-2xl p-6 md:p-8 w-full max-w-md border border-teal-500"
      >
        <h2 className="text-2xl md:text-3xl font-extrabold mb-6 text-center text-teal-400">
          Đăng ký
        </h2>
        {error && <p className="text-red-500 mb-4 text-center text-sm bg-red-900/30 p-2 rounded-lg">{error}</p>}

        <input
          type="text"
          placeholder="Tên của bạn"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full border-b border-gray-600 p-3 rounded-t-lg mb-4 text-gray-100 placeholder-gray-400 bg-gray-700 focus:border-cyan-500 outline-none text-sm"
          required
        />
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full border-b border-gray-600 p-3 rounded-t-lg mb-4 text-gray-100 placeholder-gray-400 bg-gray-700 focus:border-cyan-500 outline-none text-sm"
          required
        />
        <input
          type="password"
          placeholder="Mật khẩu"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full border-b border-gray-600 p-3 rounded-t-lg mb-6 text-gray-100 placeholder-gray-400 bg-gray-700 focus:border-cyan-500 outline-none text-sm"
          required
        />

        <button
          type="submit"
          disabled={isLoading || !isAuthReady}
          className="w-full bg-gradient-to-r from-teal-500 to-cyan-600 text-white py-3 rounded-full font-bold text-md shadow-xl hover:from-teal-600 hover:to-cyan-700 transition-all transform hover:scale-[1.01] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isLoading ? 'Đang xử lý...' : 'Đăng ký'}
        </button>
        <p className="mt-4 text-center text-gray-400 text-sm">
          Đã có tài khoản? <button type="button" onClick={() => setPage('login')} className="text-teal-400 hover:text-cyan-400 font-semibold">Đăng nhập</button>
        </p>
      </form>
    </div>
  );
};

const Policy = () => (
    <div className="p-4 md:p-8 text-center text-2xl md:text-3xl font-extrabold text-teal-400 min-h-[calc(100vh-56px)] md:min-h-[calc(100vh-48px)] flex items-center justify-center bg-gray-900">
        Chính Sách và Điều Khoản Sử Dụng
    </div>
);


// --- Main App Component ---

const App = () => {
  const [currentPage, setCurrentPage] = useState('project'); 
  const { isAuthReady, userId, userProfile, db, auth } = useAuth();
  const [currentUserProfile, setCurrentUserProfile] = useState(userProfile);

  useEffect(() => {
    setCurrentUserProfile(userProfile);
  }, [userProfile]);

  const handleLogout = () => {
    setCurrentUserProfile(null);
    setCurrentPage('project');
  };
  
  const renderPage = () => {
    if (!isAuthReady) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-gray-900 text-teal-400 text-xl">
                <span className="animate-pulse">Đang tải ứng dụng...</span>
            </div>
        );
    }
    
    switch (currentPage) {
      case 'project':
        return <ProjectOverview />;
      case 'decibel-meter':
        return <DecibelMeter setPage={setCurrentPage} />;
      case 'solutions':
        return <Solutions db={db} userId={userId} />;
      case 'healthcare':
        return <Healthcare />;
      case 'policy':
        return <Policy />;
      case 'login':
        return <Login setPage={setCurrentPage} setUserProfile={setCurrentUserProfile} isAuthReady={isAuthReady} db={db} userId={userId} />;
      case 'signup':
        return <Signup setPage={setCurrentPage} setUserProfile={setCurrentUserProfile} isAuthReady={isAuthReady} db={db} userId={userId} />;
      default:
        return <ProjectOverview />;
    }
  };

  return (
    <div className="min-h-screen">
      <Sidebar 
        currentPage={currentPage} 
        setPage={setCurrentPage} 
        userProfile={currentUserProfile}
        handleLogout={handleLogout}
      >
        {renderPage()}
      </Sidebar>
    </div>
  );
};

export default App;
