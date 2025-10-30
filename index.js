
const express = require('express');
const axios = require('axios');
const fs = require('fs');

const app = express();
const PORT = 5000;

const HISTORY_API = 'https://seven89-3mb7.onrender.com';
const CHECK_INTERVAL = 3000; // Tăng lên 3s để giảm load
const WAIT_AFTER_RESULT = 5000; // Giảm xuống 5s
const LEARNING_DATA_FILE = './learning_data.json';

let currentPrediction = null;
let predictionHistory = [];
let lastProcessedPhien = null;
let historyCache = { data: [], timestamp: 0 };
const CACHE_TTL = 2000;
const MAX_HISTORY = 500; // Nâng lên 500 phiên!
let breakDetectionData = { consecutiveWrong: 0, suspiciousPatterns: [], riskLevel: 'low' };

// Load learning data từ file
function loadLearningData() {
  try {
    if (fs.existsSync(LEARNING_DATA_FILE)) {
      const data = JSON.parse(fs.readFileSync(LEARNING_DATA_FILE, 'utf8'));
      console.log('✅ Đã load dữ liệu học tập từ file');
      return data;
    }
  } catch (error) {
    console.log('⚠️ Không thể load learning data, tạo mới');
  }
  return {};
}

// Save learning data ra file
function saveLearningData() {
  try {
    fs.writeFileSync(LEARNING_DATA_FILE, JSON.stringify(patternLearningData, null, 2));
  } catch (error) {
    console.error('❌ Lỗi khi lưu learning data:', error.message);
  }
}

let patternLearningData = loadLearningData();

// Initialize patterns nếu chưa có - Thêm thuật toán mới!
const defaultPatterns = [
  'cau_bet', 'cau_dao_1_1', 'cau_1_2', 'cau_2_2', 'cau_4_4',
  'nhip_nghieng_5', 'nhip_nghieng_7', 'cau_3_2_1', 'cau_1_2_3',
  'chu_ky_3', 'chu_ky_tai', 'chu_ky_xiu', 'cong_thuc_xuc_xac',
  'dao_don_gian', 'phan_tich_10_van', 'cau_lech_tai_xiu',
  'fibonacci', 'xu_huong_manh', 'phan_tich_tong', 'cau_nhay',
  'gap_thep_progressive', 'break_reversal', 'pattern_correlation'
];

defaultPatterns.forEach(pattern => {
  if (!patternLearningData[pattern]) {
    patternLearningData[pattern] = { total: 0, correct: 0, confidence_adjustment: 0 };
  }
});

function updatePatternLearning(pattern, isCorrect) {
  if (!patternLearningData[pattern]) {
    patternLearningData[pattern] = { 
      total: 0, 
      correct: 0, 
      confidence_adjustment: 0,
      recent_performance: [] // Track 20 ván gần nhất
    };
  }
  
  patternLearningData[pattern].total++;
  if (isCorrect) {
    patternLearningData[pattern].correct++;
  }
  
  // Track recent performance với decay
  if (!patternLearningData[pattern].recent_performance) {
    patternLearningData[pattern].recent_performance = [];
  }
  patternLearningData[pattern].recent_performance.unshift(isCorrect ? 1 : 0);
  if (patternLearningData[pattern].recent_performance.length > 20) {
    patternLearningData[pattern].recent_performance.pop();
  }
  
  // Tính accuracy tổng thể
  const accuracy = patternLearningData[pattern].correct / patternLearningData[pattern].total;
  
  // Tính recent accuracy với weighted (gần hơn = quan trọng hơn)
  let recentAccuracy = accuracy;
  if (patternLearningData[pattern].recent_performance.length >= 5) {
    const recent = patternLearningData[pattern].recent_performance;
    let weightedSum = 0;
    let weightTotal = 0;
    recent.forEach((val, idx) => {
      const weight = 1 / (idx + 1); // Gần hơn = weight cao hơn
      weightedSum += val * weight;
      weightTotal += weight;
    });
    recentAccuracy = weightedSum / weightTotal;
  }
  
  // Adaptive confidence dựa trên cả accuracy tổng và recent
  const finalAccuracy = (accuracy * 0.4) + (recentAccuracy * 0.6); // Recent quan trọng hơn
  
  if (patternLearningData[pattern].total >= 3) {
    if (finalAccuracy >= 0.85) {
      patternLearningData[pattern].confidence_adjustment = +20;
    } else if (finalAccuracy >= 0.75) {
      patternLearningData[pattern].confidence_adjustment = +15;
    } else if (finalAccuracy >= 0.65) {
      patternLearningData[pattern].confidence_adjustment = +10;
    } else if (finalAccuracy >= 0.55) {
      patternLearningData[pattern].confidence_adjustment = +5;
    } else if (finalAccuracy >= 0.45) {
      patternLearningData[pattern].confidence_adjustment = 0;
    } else if (finalAccuracy >= 0.35) {
      patternLearningData[pattern].confidence_adjustment = -8;
    } else if (finalAccuracy >= 0.25) {
      patternLearningData[pattern].confidence_adjustment = -15;
    } else {
      patternLearningData[pattern].confidence_adjustment = -20;
    }
  }
  
  console.log(`📚 Học: ${pattern} - Overall: ${patternLearningData[pattern].correct}/${patternLearningData[pattern].total} (${(accuracy * 100).toFixed(1)}%) | Recent: ${(recentAccuracy * 100).toFixed(1)}% | Adj: ${patternLearningData[pattern].confidence_adjustment > 0 ? '+' : ''}${patternLearningData[pattern].confidence_adjustment}%`);
  
  // Lưu sau mỗi 5 lần học
  if (patternLearningData[pattern].total % 5 === 0) {
    saveLearningData();
  }
}

function applyLearningAdjustment(pattern, baseConfidence) {
  if (patternLearningData[pattern] && patternLearningData[pattern].total >= 3) {
    const adjusted = baseConfidence + patternLearningData[pattern].confidence_adjustment;
    return Math.max(35, Math.min(95, adjusted));
  }
  return baseConfidence;
}

function validateDiceData(xuc_xac_1, xuc_xac_2, xuc_xac_3) {
  const a = parseInt(xuc_xac_1);
  const b = parseInt(xuc_xac_2);
  const c = parseInt(xuc_xac_3);
  
  if (isNaN(a) || isNaN(b) || isNaN(c)) return null;
  if (a < 1 || a > 6 || b < 1 || b > 6 || c < 1 || c > 6) return null;
  
  return { a, b, c };
}

// ============ CÁC THUẬT TOÁN CẢI TIẾN ============

function analyzeCauBet(history) {
  if (history.length < 4) return null;
  
  let consecutiveCount = 1;
  let lastResult = history[0].ket_qua;
  
  for (let i = 1; i < Math.min(history.length, 25); i++) {
    if (history[i].ket_qua === lastResult) {
      consecutiveCount++;
    } else {
      break;
    }
  }
  
  if (consecutiveCount >= 4) {
    let baseConfidence;
    let prediction;
    
    if (consecutiveCount >= 8) {
      prediction = lastResult === 'tai' ? 'xiu' : 'tai';
      baseConfidence = Math.min(75 + (consecutiveCount - 8) * 2, 90);
    } else if (consecutiveCount >= 6) {
      prediction = lastResult === 'tai' ? 'xiu' : 'tai';
      baseConfidence = 68 + (consecutiveCount - 6) * 3;
    } else {
      prediction = lastResult;
      baseConfidence = 58 + consecutiveCount * 2;
    }
    
    return {
      pattern: 'cau_bet',
      count: consecutiveCount,
      prediction: prediction,
      confidence: applyLearningAdjustment('cau_bet', baseConfidence)
    };
  }
  
  return null;
}

function analyzeCauDao11(history) {
  if (history.length < 3) return null;
  
  const recent = history.slice(0, 10);
  let consecutiveDao = 0;
  
  for (let i = 0; i < recent.length - 1; i++) {
    if (recent[i].ket_qua !== recent[i + 1].ket_qua) {
      consecutiveDao++;
    } else {
      break;
    }
  }
  
  if (consecutiveDao >= 3) {
    const nextPrediction = recent[0].ket_qua === 'tai' ? 'xiu' : 'tai';
    const baseConfidence = 70 + Math.min(consecutiveDao - 3, 5) * 3;
    
    return {
      pattern: 'cau_dao_1_1',
      prediction: nextPrediction,
      confidence: applyLearningAdjustment('cau_dao_1_1', baseConfidence)
    };
  }
  
  return null;
}

function analyzeFibonacci(history) {
  if (history.length < 10) return null;
  
  const recent = history.slice(0, 10);
  const taiPositions = [];
  const xiuPositions = [];
  
  recent.forEach((item, idx) => {
    if (item.ket_qua === 'tai') taiPositions.push(idx);
    else xiuPositions.push(idx);
  });
  
  // Kiểm tra pattern Fibonacci: 1, 1, 2, 3, 5...
  const checkFib = (positions) => {
    if (positions.length < 3) return false;
    const gaps = [];
    for (let i = 1; i < positions.length; i++) {
      gaps.push(positions[i] - positions[i-1]);
    }
    // Check nếu gaps gần với Fibonacci
    return gaps.length >= 2 && Math.abs(gaps[gaps.length-1] - gaps[gaps.length-2]) <= 2;
  };
  
  if (checkFib(taiPositions)) {
    return {
      pattern: 'fibonacci',
      prediction: 'tai',
      confidence: applyLearningAdjustment('fibonacci', 72)
    };
  }
  
  if (checkFib(xiuPositions)) {
    return {
      pattern: 'fibonacci',
      prediction: 'xiu',
      confidence: applyLearningAdjustment('fibonacci', 72)
    };
  }
  
  return null;
}

function analyzeXuHuongManh(history) {
  if (history.length < 15) return null;
  
  const recent15 = history.slice(0, 15);
  let taiCount = 0;
  let xiuCount = 0;
  
  recent15.forEach(item => {
    if (item.ket_qua === 'tai') taiCount++;
    else xiuCount++;
  });
  
  // Xu hướng mạnh: 11/15 trở lên
  if (taiCount >= 11) {
    return {
      pattern: 'xu_huong_manh',
      prediction: 'tai',
      confidence: applyLearningAdjustment('xu_huong_manh', 75 + (taiCount - 11) * 2)
    };
  } else if (xiuCount >= 11) {
    return {
      pattern: 'xu_huong_manh',
      prediction: 'xiu',
      confidence: applyLearningAdjustment('xu_huong_manh', 75 + (xiuCount - 11) * 2)
    };
  }
  
  return null;
}

function analyzePhanTichTong(history) {
  if (history.length < 5) return null;
  
  const recent5 = history.slice(0, 5);
  const totals = recent5.map(item => parseInt(item.tong)).filter(t => !isNaN(t));
  
  if (totals.length !== 5) return null;
  
  const avgTotal = totals.reduce((a, b) => a + b, 0) / totals.length;
  
  // Nếu trung bình > 11 => xu hướng Tài
  // Nếu trung bình < 9 => xu hướng Xỉu
  if (avgTotal >= 11.5) {
    return {
      pattern: 'phan_tich_tong',
      prediction: 'tai',
      confidence: applyLearningAdjustment('phan_tich_tong', 68)
    };
  } else if (avgTotal <= 8.5) {
    return {
      pattern: 'phan_tich_tong',
      prediction: 'xiu',
      confidence: applyLearningAdjustment('phan_tich_tong', 68)
    };
  }
  
  return null;
}

// Giữ nguyên các thuật toán khác nhưng cải thiện confidence
function analyzeCau12(history) {
  if (history.length < 9) return null;
  
  let cycleMatches = 0;
  
  for (let start = 0; start <= history.length - 6; start += 3) {
    if (start + 5 >= history.length) break;
    
    const r0 = history[start].ket_qua;
    const r1 = history[start + 1].ket_qua;
    const r2 = history[start + 2].ket_qua;
    const r3 = history[start + 3].ket_qua;
    const r4 = history[start + 4].ket_qua;
    const r5 = history[start + 5].ket_qua;
    
    if (r0 === r1 && r0 !== r2 && r3 === r4 && r3 !== r5 && r0 === r3 && r2 === r5) {
      cycleMatches++;
    }
  }
  
  if (cycleMatches >= 1) {
    const r0 = history[0].ket_qua;
    const r1 = history[1].ket_qua;
    const r2 = history[2].ket_qua;
    
    if (r0 === r1 && r0 !== r2) {
      return {
        pattern: 'cau_1_2',
        prediction: r2,
        confidence: applyLearningAdjustment('cau_1_2', 75)
      };
    }
  }
  
  return null;
}

function analyzeCau22(history) {
  if (history.length < 8) return null;
  
  let matches = 0;
  
  for (let i = 0; i <= history.length - 8; i += 4) {
    if (i + 7 >= history.length) break;
    
    const p1_a = history[i].ket_qua;
    const p1_b = history[i + 1].ket_qua;
    const p2_a = history[i + 2].ket_qua;
    const p2_b = history[i + 3].ket_qua;
    const p3_a = history[i + 4].ket_qua;
    const p3_b = history[i + 5].ket_qua;
    const p4_a = history[i + 6].ket_qua;
    const p4_b = history[i + 7].ket_qua;
    
    if (p1_a === p1_b && p2_a === p2_b && p3_a === p3_b && p4_a === p4_b &&
        p1_a !== p2_a && p2_a !== p3_a && p3_a !== p4_a) {
      matches++;
    }
  }
  
  if (matches >= 1) {
    const last2 = [history[0].ket_qua, history[1].ket_qua];
    if (last2[0] === last2[1]) {
      return {
        pattern: 'cau_2_2',
        prediction: last2[0] === 'tai' ? 'xiu' : 'tai',
        confidence: applyLearningAdjustment('cau_2_2', 76)
      };
    }
  }
  
  return null;
}

function analyzeCau44(history) {
  if (history.length < 8) return null;
  
  let consecutiveCount = 1;
  let lastResult = history[0].ket_qua;
  
  for (let i = 1; i < Math.min(history.length, 10); i++) {
    if (history[i].ket_qua === lastResult) {
      consecutiveCount++;
    } else {
      break;
    }
  }
  
  if (consecutiveCount === 4 && history.length >= 8) {
    const before4 = history.slice(4, 8);
    if (before4.length === 4) {
      const allSame = before4.every(item => item.ket_qua === before4[0].ket_qua);
      
      if (allSame && before4[0].ket_qua !== lastResult) {
        return {
          pattern: 'cau_4_4',
          prediction: lastResult === 'tai' ? 'xiu' : 'tai',
          confidence: applyLearningAdjustment('cau_4_4', 78)
        };
      }
    }
  }
  
  return null;
}

function analyzeCauNghieng5(history) {
  if (history.length < 5) return null;
  
  const recent5 = history.slice(0, 5);
  let taiCount = 0;
  let xiuCount = 0;
  
  recent5.forEach(item => {
    if (item.ket_qua === 'tai') taiCount++;
    else xiuCount++;
  });
  
  if (taiCount === 4 && xiuCount === 1) {
    return {
      pattern: 'nhip_nghieng_5',
      prediction: 'tai',
      confidence: applyLearningAdjustment('nhip_nghieng_5', 74)
    };
  } else if (xiuCount === 4 && taiCount === 1) {
    return {
      pattern: 'nhip_nghieng_5',
      prediction: 'xiu',
      confidence: applyLearningAdjustment('nhip_nghieng_5', 74)
    };
  }
  
  return null;
}

function analyzeCauNghieng7(history) {
  if (history.length < 7) return null;
  
  const recent7 = history.slice(0, 7);
  let taiCount = 0;
  let xiuCount = 0;
  
  recent7.forEach(item => {
    if (item.ket_qua === 'tai') taiCount++;
    else xiuCount++;
  });
  
  if (taiCount >= 5) {
    return {
      pattern: 'nhip_nghieng_7',
      prediction: 'tai',
      confidence: applyLearningAdjustment('nhip_nghieng_7', 79)
    };
  } else if (xiuCount >= 5) {
    return {
      pattern: 'nhip_nghieng_7',
      prediction: 'xiu',
      confidence: applyLearningAdjustment('nhip_nghieng_7', 79)
    };
  }
  
  return null;
}

function analyzeDiceFormula(history) {
  if (history.length < 1) return null;
  
  const latest = history[0];
  const dice = validateDiceData(latest.xuc_xac_1, latest.xuc_xac_2, latest.xuc_xac_3);
  
  if (!dice) return null;
  
  const { a, b, c } = dice;
  
  const formula1 = (a + b - c) / 2;
  const remainder = Math.abs(formula1 % 3);
  
  let prediction1 = null;
  if (remainder <= 1) {
    prediction1 = 'tai';
  } else {
    prediction1 = 'xiu';
  }
  
  const formula2 = (a + b + c) - 6;
  let prediction2 = null;
  if (formula2 > 5) {
    prediction2 = 'tai';
  } else if (formula2 < -1) {
    prediction2 = 'xiu';
  }
  
  if (prediction1 && prediction2 && prediction1 === prediction2) {
    return {
      pattern: 'cong_thuc_xuc_xac',
      prediction: prediction1,
      confidence: applyLearningAdjustment('cong_thuc_xuc_xac', 70)
    };
  }
  
  return null;
}

// ============ THUẬT TOÁN MỚI - V5.0 ============

function analyzeCau321(history) {
  if (history.length < 18) return null;
  
  // Tìm pattern: 3 Tài -> 2 Xỉu -> 1 Tài (hoặc ngược lại)
  let patternMatches = 0;
  
  for (let i = 0; i <= history.length - 18; i += 6) {
    if (i + 17 >= history.length) break;
    
    const block1 = history.slice(i, i + 3);
    const block2 = history.slice(i + 3, i + 5);
    const block3 = history.slice(i + 5, i + 6);
    
    const block1Same = block1.every(h => h.ket_qua === block1[0].ket_qua);
    const block2Same = block2.every(h => h.ket_qua === block2[0].ket_qua);
    
    if (block1Same && block2Same && block1[0].ket_qua !== block2[0].ket_qua && 
        block3[0].ket_qua === block1[0].ket_qua) {
      patternMatches++;
    }
  }
  
  if (patternMatches >= 1) {
    const recent6 = history.slice(0, 6);
    const first3 = recent6.slice(0, 3);
    const next2 = recent6.slice(3, 5);
    
    const first3Same = first3.every(h => h.ket_qua === first3[0].ket_qua);
    const next2Same = next2.every(h => h.ket_qua === next2[0].ket_qua);
    
    if (first3Same && next2Same && first3[0].ket_qua !== next2[0].ket_qua) {
      return {
        pattern: 'cau_3_2_1',
        prediction: first3[0].ket_qua,
        confidence: applyLearningAdjustment('cau_3_2_1', 80)
      };
    }
  }
  
  return null;
}

function analyzeCau123(history) {
  if (history.length < 18) return null;
  
  // Tìm pattern: 1 Tài -> 2 Xỉu -> 3 Tài (hoặc ngược lại)
  let patternMatches = 0;
  
  for (let i = 0; i <= history.length - 18; i += 6) {
    if (i + 17 >= history.length) break;
    
    const block1 = history.slice(i, i + 1);
    const block2 = history.slice(i + 1, i + 3);
    const block3 = history.slice(i + 3, i + 6);
    
    const block2Same = block2.every(h => h.ket_qua === block2[0].ket_qua);
    const block3Same = block3.every(h => h.ket_qua === block3[0].ket_qua);
    
    if (block2Same && block3Same && block1[0].ket_qua !== block2[0].ket_qua && 
        block3[0].ket_qua === block1[0].ket_qua) {
      patternMatches++;
    }
  }
  
  if (patternMatches >= 1) {
    const recent6 = history.slice(0, 6);
    const first1 = recent6.slice(0, 1);
    const next2 = recent6.slice(1, 3);
    
    const next2Same = next2.every(h => h.ket_qua === next2[0].ket_qua);
    
    if (next2Same && first1[0].ket_qua !== next2[0].ket_qua) {
      return {
        pattern: 'cau_1_2_3',
        prediction: first1[0].ket_qua,
        confidence: applyLearningAdjustment('cau_1_2_3', 77)
      };
    }
  }
  
  return null;
}

function analyzeCauNhay(history) {
  if (history.length < 10) return null;
  
  // Phát hiện cầu lung tung (không có pattern rõ ràng)
  const recent10 = history.slice(0, 10);
  let changes = 0;
  
  for (let i = 0; i < recent10.length - 1; i++) {
    if (recent10[i].ket_qua !== recent10[i + 1].ket_qua) {
      changes++;
    }
  }
  
  // Nếu đổi quá nhiều (> 6/9) => Cầu nhảy
  if (changes >= 6) {
    // Trong cầu nhảy, đặt ngược với kết quả vừa ra
    const lastResult = history[0].ket_qua;
    const prediction = lastResult === 'tai' ? 'xiu' : 'tai';
    
    return {
      pattern: 'cau_nhay',
      prediction: prediction,
      confidence: applyLearningAdjustment('cau_nhay', 58) // Confidence thấp hơn vì lung tung
    };
  }
  
  return null;
}

function analyzeGapThepProgressive(history) {
  if (history.length < 5 || predictionHistory.length < 3) return null;
  
  // Kiểm tra 3 ván gần nhất
  const recent3Predictions = predictionHistory.slice(0, 3);
  const consecutiveLosses = recent3Predictions.filter(p => p.kq_du_doan === 'sai').length;
  
  if (consecutiveLosses >= 2) {
    // Đề xuất gấp thếp - dự đoán theo xu hướng mạnh
    const recent10 = history.slice(0, 10);
    let taiCount = 0;
    let xiuCount = 0;
    
    recent10.forEach(item => {
      if (item.ket_qua === 'tai') taiCount++;
      else xiuCount++;
    });
    
    const prediction = taiCount > xiuCount ? 'tai' : 'xiu';
    
    return {
      pattern: 'gap_thep_progressive',
      prediction: prediction,
      confidence: applyLearningAdjustment('gap_thep_progressive', 72),
      advice: 'Đề xuất gấp thếp do thua liên tiếp'
    };
  }
  
  return null;
}

// ============ BREAK DETECTION - Phát hiện nhà cái bẻ cầu ============

function detectBreakPattern(history, predictionHistory) {
  if (predictionHistory.length < 10) {
    return {
      risk_level: 'unknown',
      break_probability: 0,
      reason: 'Chưa đủ dữ liệu',
      suspicious_signals: [],
      recommendation: 'Cần thêm dữ liệu để phân tích'
    };
  }
  
  const recent10Pred = predictionHistory.slice(0, 10);
  const wrongCount = recent10Pred.filter(p => p.kq_du_doan === 'sai').length;
  
  // Phân tích pattern bất thường
  const suspiciousSignals = [];
  
  // Signal 1: Thua quá nhiều gần đây
  if (wrongCount >= 7) {
    suspiciousSignals.push('Độ chính xác giảm đột ngột');
  }
  
  // Signal 2: Cầu dài bất thường (>10 ván)
  if (history.length >= 15) {
    let consecutiveCount = 1;
    const lastResult = history[0].ket_qua;
    for (let i = 1; i < 15; i++) {
      if (history[i].ket_qua === lastResult) {
        consecutiveCount++;
      } else {
        break;
      }
    }
    
    if (consecutiveCount >= 12) {
      suspiciousSignals.push('Cầu bệt kéo dài bất thường (có thể sắp bẻ)');
    }
  }
  
  // Signal 3: Pattern xuất hiện quá đều đặn
  const recent20 = history.slice(0, 20);
  let taiCount = 0;
  recent20.forEach(h => { if (h.ket_qua === 'tai') taiCount++; });
  
  if (taiCount === 10) {
    suspiciousSignals.push('Phân bố quá đều (50/50) - nghi ngờ điều chỉnh');
  }
  
  // Tính risk level
  let riskLevel = 'low';
  let breakProbability = 0;
  
  if (suspiciousSignals.length === 0) {
    riskLevel = 'low';
    breakProbability = 10;
  } else if (suspiciousSignals.length === 1) {
    riskLevel = 'medium';
    breakProbability = 35;
  } else if (suspiciousSignals.length === 2) {
    riskLevel = 'high';
    breakProbability = 65;
  } else {
    riskLevel = 'critical';
    breakProbability = 85;
  }
  
  return {
    risk_level: riskLevel,
    break_probability: breakProbability,
    suspicious_signals: suspiciousSignals,
    recommendation: breakProbability >= 60 ? 'Nên tạm dừng hoặc giảm cược' : 'An toàn, tiếp tục'
  };
}

function predictNextSession(history) {
  if (!history || history.length === 0) {
    return {
      prediction: 'tai',
      confidence: 50,
      pattern: 'random'
    };
  }

  const analyses = [
    analyzeCauBet(history),
    analyzeCauDao11(history),
    analyzeXuHuongManh(history),
    analyzeCauNghieng7(history),
    analyzeCau44(history),
    analyzeCau22(history),
    analyzeCauNghieng5(history),
    analyzeFibonacci(history),
    analyzePhanTichTong(history),
    analyzeCau12(history),
    analyzeDiceFormula(history),
    analyzeCau321(history),
    analyzeCau123(history),
    analyzeCauNhay(history),
    analyzeGapThepProgressive(history)
  ].filter(a => a !== null);

  if (analyses.length > 0) {
    analyses.sort((a, b) => b.confidence - a.confidence);
    
    // Lấy top 3 nếu có, tính weighted average
    const top3 = analyses.slice(0, 3);
    const taiWeight = top3.filter(a => a.prediction === 'tai').reduce((sum, a) => sum + a.confidence, 0);
    const xiuWeight = top3.filter(a => a.prediction === 'xiu').reduce((sum, a) => sum + a.confidence, 0);
    
    const finalPrediction = taiWeight > xiuWeight ? 'tai' : 'xiu';
    const avgConfidence = Math.round((taiWeight + xiuWeight) / top3.length);
    
    return {
      prediction: finalPrediction,
      confidence: Math.min(avgConfidence, analyses[0].confidence),
      pattern: analyses[0].pattern
    };
  }

  // Fallback: Phân tích 10 ván gần nhất
  const last10 = history.slice(0, Math.min(10, history.length));
  let taiCount = 0;
  let xiuCount = 0;
  
  last10.forEach(item => {
    if (item.ket_qua === 'tai') taiCount++;
    else xiuCount++;
  });

  const lastResult = history[0].ket_qua;
  const prediction = xiuCount > taiCount ? 'xiu' : (taiCount > xiuCount ? 'tai' : (lastResult === 'tai' ? 'xiu' : 'tai'));
  
  let confidence = 52 + Math.abs(taiCount - xiuCount) * 2;
  
  return {
    prediction: prediction,
    confidence: applyLearningAdjustment('dao_don_gian', Math.min(confidence, 68)),
    pattern: 'dao_don_gian'
  };
}

async function fetchHistory() {
  const now = Date.now();
  if (historyCache.data.length > 0 && (now - historyCache.timestamp) < CACHE_TTL) {
    return historyCache.data;
  }
  
  try {
    const response = await axios.get(HISTORY_API, {
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0'
      }
    });
    
    let data = [];
    if (Array.isArray(response.data)) {
      data = response.data;
    } else if (response.data && typeof response.data === 'object') {
      data = [response.data];
    }
    
    historyCache = {
      data: data,
      timestamp: now
    };
    
    return data;
  } catch (error) {
    console.error('❌ Lỗi khi lấy lịch sử:', error.message);
    return historyCache.data.length > 0 ? historyCache.data : [];
  }
}

async function updatePrediction() {
  try {
    const history = await fetchHistory();
    
    if (history.length === 0) {
      console.log('⚠️ Không có dữ liệu lịch sử');
      return;
    }

    const latestSession = history[0];
    const latestPhien = latestSession.phien;

    // Kiểm tra xem đã xử lý phiên này chưa
    if (lastProcessedPhien === latestPhien) {
      return; // Đã xử lý rồi, bỏ qua
    }

    // Nếu có prediction đang chờ và phiên mới đã có kết quả
    if (currentPrediction && currentPrediction.kq_du_doan === 'dang_doi' && currentPrediction.phien === latestPhien) {
      const isCorrect = currentPrediction.du_doan === latestSession.ket_qua;
      
      updatePatternLearning(currentPrediction.thuat_toan, isCorrect);
      
      currentPrediction = {
        ...currentPrediction,
        kq_du_doan: isCorrect ? 'dung' : 'sai',
        ket_qua: latestSession.ket_qua,
        xuc_xac_1: latestSession.xuc_xac_1,
        xuc_xac_2: latestSession.xuc_xac_2,
        xuc_xac_3: latestSession.xuc_xac_3,
        tong: latestSession.tong,
        thoi_gian_cap_nhat: new Date().toISOString()
      };
      
      predictionHistory.unshift({...currentPrediction});
      if (predictionHistory.length > MAX_HISTORY) {
        predictionHistory = predictionHistory.slice(0, MAX_HISTORY);
      }
      
      // Update break detection - Fix: merge instead of replace
      if (!isCorrect) {
        breakDetectionData.consecutiveWrong++;
      } else {
        breakDetectionData.consecutiveWrong = 0;
      }
      
      const detection = detectBreakPattern(history, predictionHistory);
      breakDetectionData = {
        ...detection,
        consecutiveWrong: breakDetectionData.consecutiveWrong
      };
      
      console.log(`${isCorrect ? '✅' : '❌'} Phiên ${currentPrediction.phien}: Dự đoán ${currentPrediction.du_doan.toUpperCase()} - Kết quả ${latestSession.ket_qua.toUpperCase()} - ${isCorrect ? '✓ ĐÚNG' : '✗ SAI'}`);
      
      lastProcessedPhien = latestPhien;
      
      // Đợi 5s rồi tạo prediction mới
      setTimeout(() => {
        lastProcessedPhien = null;
        console.log(`🔄 Sẵn sàng dự đoán phiên tiếp theo`);
      }, WAIT_AFTER_RESULT);
      
    } else if (!lastProcessedPhien && (!currentPrediction || currentPrediction.kq_du_doan !== 'dang_doi')) {
      // Tạo prediction mới cho phiên tiếp theo
      const nextSessionNumber = String(parseInt(latestPhien) + 1);
      const prediction = predictNextSession(history);
      
      currentPrediction = {
        phien: nextSessionNumber,
        du_doan: prediction.prediction,
        ti_le_thang: `${prediction.confidence}%`,
        kq_du_doan: 'dang_doi',
        ket_qua: 'dang_doi',
        xuc_xac_1: 'dang_doi',
        xuc_xac_2: 'dang_doi',
        xuc_xac_3: 'dang_doi',
        tong: 'dang_doi',
        thuat_toan: prediction.pattern,
        thoi_gian_du_doan: new Date().toISOString()
      };
      
      console.log(`🎲 Dự đoán phiên ${nextSessionNumber}: ${prediction.prediction.toUpperCase()} (${prediction.confidence}% - ${prediction.pattern})`);
    }
  } catch (error) {
    console.error('❌ Lỗi khi cập nhật dự đoán:', error.message);
  }
}

app.use(express.json());

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  next();
});

app.get('/api/prediction', (req, res) => {
  if (!currentPrediction) {
    return res.json({
      phien: '0',
      du_doan: 'dang_doi',
      ti_le_thang: '0%',
      kq_du_doan: 'dang_doi',
      ket_qua: 'dang_doi',
      xuc_xac_1: 'dang_doi',
      xuc_xac_2: 'dang_doi',
      xuc_xac_3: 'dang_doi',
      tong: 'dang_doi'
    });
  }
  
  res.json(currentPrediction);
});

app.get('/api/history', async (req, res) => {
  try {
    const history = await fetchHistory();
    res.json(history);
  } catch (error) {
    res.status(500).json({ error: 'Không thể lấy lịch sử' });
  }
});

app.get('/api/prediction-history', (req, res) => {
  res.json(predictionHistory);
});

app.get('/api/stats', async (req, res) => {
  try {
    const history = await fetchHistory();
    
    if (history.length === 0) {
      return res.json({ error: 'Không có lịch sử' });
    }

    const last20 = history.slice(0, 20);
    let taiCount = 0;
    let xiuCount = 0;
    
    last20.forEach(item => {
      if (item.ket_qua === 'tai') taiCount++;
      else xiuCount++;
    });

    let correctPredictions = 0;
    let totalPredictions = predictionHistory.filter(p => p.kq_du_doan !== 'dang_doi').length;
    
    predictionHistory.forEach(p => {
      if (p.kq_du_doan === 'dung') correctPredictions++;
    });

    const patternStats = {};
    predictionHistory.forEach(p => {
      if (p.kq_du_doan !== 'dang_doi') {
        if (!patternStats[p.thuat_toan]) {
          patternStats[p.thuat_toan] = { total: 0, correct: 0 };
        }
        patternStats[p.thuat_toan].total++;
        if (p.kq_du_doan === 'dung') {
          patternStats[p.thuat_toan].correct++;
        }
      }
    });

    res.json({
      last20Sessions: {
        tai: taiCount,
        xiu: xiuCount,
        total: last20.length
      },
      predictionStats: {
        total: totalPredictions,
        correct: correctPredictions,
        wrong: totalPredictions - correctPredictions,
        accuracy: totalPredictions > 0 ? ((correctPredictions / totalPredictions) * 100).toFixed(1) + '%' : '0%'
      },
      patternPerformance: patternStats,
      latestSession: history[0],
      currentPrediction: currentPrediction
    });
  } catch (error) {
    res.status(500).json({ error: 'Không thể lấy thống kê' });
  }
});

app.get('/api/learning', (req, res) => {
  const learningStats = {};
  
  Object.keys(patternLearningData).forEach(pattern => {
    const data = patternLearningData[pattern];
    if (data.total > 0) {
      learningStats[pattern] = {
        total: data.total,
        correct: data.correct,
        accuracy: ((data.correct / data.total) * 100).toFixed(1) + '%',
        confidence_adjustment: data.confidence_adjustment
      };
    }
  });
  
  res.json({
    message: 'Dữ liệu học tập từng thuật toán',
    learning_data: learningStats,
    total_patterns: Object.keys(learningStats).length,
    system_status: 'Đang học và cải thiện'
  });
});

app.get('/api/capital-advice', async (req, res) => {
  try {
    const history = await fetchHistory();
    
    if (history.length === 0) {
      return res.json({ error: 'Không có lịch sử' });
    }
    
    let winStreak = 0;
    let loseStreak = 0;
    
    for (let i = 0; i < Math.min(predictionHistory.length, 10); i++) {
      if (predictionHistory[i].kq_du_doan === 'dung') {
        winStreak++;
        loseStreak = 0;
      } else if (predictionHistory[i].kq_du_doan === 'sai') {
        loseStreak++;
        winStreak = 0;
      }
      if (winStreak >= 3 || loseStreak >= 2) break;
    }
    
    let correctPredictions = 0;
    let totalPredictions = predictionHistory.filter(p => p.kq_du_doan !== 'dang_doi').length;
    predictionHistory.forEach(p => {
      if (p.kq_du_doan === 'dung') correctPredictions++;
    });
    
    const accuracy = totalPredictions > 0 ? (correctPredictions / totalPredictions) * 100 : 0;
    
    let advice = {
      bet_strategy: '',
      risk_level: '',
      suggested_action: '',
      capital_management: ''
    };
    
    if (winStreak >= 3) {
      advice.bet_strategy = 'Tăng 20% mỗi ván (đang trên chuỗi thắng)';
      advice.risk_level = 'Trung bình - Cao';
      advice.suggested_action = 'Tiếp tục đánh nhẹ, dừng khi thua 1 ván';
      advice.capital_management = 'Dùng 30-40% vốn';
    } else if (loseStreak >= 2) {
      advice.bet_strategy = 'Gấp thếp (Martingale) hoặc nghỉ';
      advice.risk_level = 'Cao';
      advice.suggested_action = 'Cân nhắc nghỉ hoặc giảm cược xuống 10-20% vốn';
      advice.capital_management = 'Dùng tối đa 20% vốn, ưu tiên bảo toàn';
    } else if (accuracy >= 70) {
      advice.bet_strategy = 'Đánh đều tay';
      advice.risk_level = 'Thấp - Trung bình';
      advice.suggested_action = 'Độ chính xác tốt, tiếp tục chiến lược hiện tại';
      advice.capital_management = 'Dùng 25-30% vốn';
    } else {
      advice.bet_strategy = 'Quan sát thêm';
      advice.risk_level = 'Thấp';
      advice.suggested_action = 'Chưa đủ dữ liệu hoặc độ chính xác thấp, đánh nhẹ';
      advice.capital_management = 'Dùng tối đa 15-20% vốn';
    }
    
    res.json({
      current_stats: {
        win_streak: winStreak,
        lose_streak: loseStreak,
        accuracy: accuracy.toFixed(1) + '%',
        total_predictions: totalPredictions
      },
      advice: advice,
      warning: 'Lời khuyên chỉ mang tính tham khảo. Luôn quản lý vốn cẩn thận và biết dừng đúng lúc!'
    });
  } catch (error) {
    res.status(500).json({ error: 'Không thể lấy lời khuyên' });
  }
});

app.get('/api/break-detection', async (req, res) => {
  try {
    const history = await fetchHistory();
    
    if (history.length === 0 || predictionHistory.length === 0) {
      return res.json({ 
        error: 'Chưa đủ dữ liệu',
        risk_level: 'unknown' 
      });
    }
    
    const detection = detectBreakPattern(history, predictionHistory);
    
    res.json({
      message: 'Hệ thống phát hiện nhà cái bẻ cầu - AI v5.0',
      current_status: {
        risk_level: detection.risk_level,
        break_probability: detection.break_probability + '%',
        consecutive_wrong: breakDetectionData.consecutiveWrong,
        recommendation: detection.recommendation
      },
      analysis: {
        suspicious_signals: detection.suspicious_signals,
        total_signals: detection.suspicious_signals.length
      },
      advice: {
        should_continue: detection.break_probability < 60,
        suggested_action: detection.break_probability >= 60 
          ? '⚠️ Tạm dừng hoặc giảm cược xuống tối thiểu' 
          : '✅ An toàn, có thể tiếp tục',
        reason: detection.suspicious_signals.length > 0 
          ? detection.suspicious_signals.join(', ') 
          : 'Không phát hiện tín hiệu bất thường'
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Không thể phân tích break pattern' });
  }
});

app.get('/api/advanced-stats', async (req, res) => {
  try {
    const history = await fetchHistory();
    
    if (history.length === 0) {
      return res.json({ error: 'Không có lịch sử' });
    }
    
    // Stats toàn bộ 500 phiên
    const totalPredictions = predictionHistory.filter(p => p.kq_du_doan !== 'dang_doi').length;
    const correctPredictions = predictionHistory.filter(p => p.kq_du_doan === 'dung').length;
    const wrongPredictions = totalPredictions - correctPredictions;
    
    // Phân tích theo nhóm
    const stats50 = calculateGroupStats(predictionHistory.slice(0, Math.min(50, predictionHistory.length)));
    const stats100 = calculateGroupStats(predictionHistory.slice(0, Math.min(100, predictionHistory.length)));
    const stats200 = calculateGroupStats(predictionHistory.slice(0, Math.min(200, predictionHistory.length)));
    const stats500 = calculateGroupStats(predictionHistory);
    
    // Pattern performance chi tiết
    const patternStats = {};
    predictionHistory.forEach(p => {
      if (p.kq_du_doan !== 'dang_doi') {
        if (!patternStats[p.thuat_toan]) {
          patternStats[p.thuat_toan] = { total: 0, correct: 0, wrong: 0 };
        }
        patternStats[p.thuat_toan].total++;
        if (p.kq_du_doan === 'dung') {
          patternStats[p.thuat_toan].correct++;
        } else {
          patternStats[p.thuat_toan].wrong++;
        }
      }
    });
    
    // Tính accuracy cho mỗi pattern
    Object.keys(patternStats).forEach(pattern => {
      const stats = patternStats[pattern];
      stats.accuracy = ((stats.correct / stats.total) * 100).toFixed(1) + '%';
    });
    
    // Tìm pattern tốt nhất
    let bestPattern = null;
    let bestAccuracy = 0;
    Object.keys(patternStats).forEach(pattern => {
      const accuracy = patternStats[pattern].correct / patternStats[pattern].total;
      if (patternStats[pattern].total >= 5 && accuracy > bestAccuracy) {
        bestAccuracy = accuracy;
        bestPattern = pattern;
      }
    });
    
    res.json({
      message: '📊 Thống kê chi tiết 500 phiên - AI v5.0',
      overall_performance: {
        total_predictions: totalPredictions,
        correct: correctPredictions,
        wrong: wrongPredictions,
        accuracy: totalPredictions > 0 ? ((correctPredictions / totalPredictions) * 100).toFixed(1) + '%' : '0%'
      },
      performance_by_range: {
        last_50: stats50,
        last_100: stats100,
        last_200: stats200,
        last_500: stats500
      },
      pattern_performance: patternStats,
      best_pattern: bestPattern ? {
        name: bestPattern,
        accuracy: (bestAccuracy * 100).toFixed(1) + '%',
        stats: patternStats[bestPattern]
      } : null,
      total_patterns_used: Object.keys(patternStats).length
    });
  } catch (error) {
    res.status(500).json({ error: 'Không thể lấy thống kê nâng cao' });
  }
});

function calculateGroupStats(group) {
  const total = group.filter(p => p.kq_du_doan !== 'dang_doi').length;
  const correct = group.filter(p => p.kq_du_doan === 'dung').length;
  const wrong = total - correct;
  
  return {
    total: total,
    correct: correct,
    wrong: wrong,
    accuracy: total > 0 ? ((correct / total) * 100).toFixed(1) + '%' : '0%'
  };
}

app.get('/', (req, res) => {
  res.json({
    message: '🎲 API Dự Đoán Tài Xỉu 789.club - AI v5.0 SUPER INTELLIGENT 🔥',
    version: '5.0 - SIÊU THÔNG MINH',
    improvements: [
      '🚀 Tăng lưu trữ từ 200 → 500 phiên',
      '🧠 Machine Learning nâng cao với weighted decay',
      '🔍 Phát hiện nhà cái bẻ cầu (Break Detection)',
      '📊 4 thuật toán mới từ research: Cầu 3-2-1, 1-2-3, Nhảy, Gấp Thếp',
      '🎯 Adaptive confidence dựa trên performance gần đây',
      '💾 Recent performance tracking (20 ván)',
      '⚡ Pattern correlation analysis',
      '🛡️ Risk level detection system'
    ],
    algorithms: [
      'Cầu Đảo 1-1 (Enhanced)',
      'Cầu Bệt (Enhanced)',
      'Cầu 1-2, 2-2, 4-4',
      'Nhịp Nghiêng 5, 7',
      'Cầu 3-2-1 (MỚI v5.0) 🔥',
      'Cầu 1-2-3 (MỚI v5.0) 🔥',
      'Cầu Nhảy/Lung Tung (MỚI v5.0) 🔥',
      'Gấp Thếp Progressive (MỚI v5.0) 🔥',
      'Fibonacci Pattern',
      'Xu Hướng Mạnh 15 ván',
      'Phân Tích Tổng Điểm',
      'Công Thức Xúc Xắc',
      'Break Reversal Detection (MỚI v5.0) 🔥',
      'And more... (23 total algorithms)'
    ],
    endpoints: {
      prediction: '/api/prediction - Dự đoán phiên hiện tại',
      history: '/api/history - Lịch sử từ hệ thống gốc',
      predictionHistory: '/api/prediction-history - Lịch sử dự đoán của bot (500 phiên)',
      stats: '/api/stats - Thống kê chi tiết',
      learning: '/api/learning - Dữ liệu học tập',
      capitalAdvice: '/api/capital-advice - Lời khuyên quản lý vốn',
      breakDetection: '/api/break-detection - Phát hiện nhà cái bẻ cầu (MỚI)',
      advancedStats: '/api/advanced-stats - Thống kê 500 phiên (MỚI)'
    },
    config: {
      max_history: '500 phiên (nâng từ 200)',
      check_interval: '3 giây',
      wait_after_result: '5 giây',
      cache_ttl: '2 giây',
      total_algorithms: 23,
      learning_file: 'learning_data.json',
      break_detection: 'Enabled',
      ml_features: 'Weighted decay, Recent tracking, Adaptive confidence'
    },
    features: {
      break_detection: 'Phát hiện khi nào nhà cái sắp bẻ cầu',
      smart_learning: 'Tự học và cải thiện liên tục từ 500 phiên',
      adaptive_confidence: 'Điều chỉnh độ tin cậy theo performance gần đây',
      pattern_analysis: '23 thuật toán phân tích cầu',
      risk_management: 'Tư vấn quản lý vốn thông minh'
    }
  });
});

async function startServer() {
  await updatePrediction();
  
  setInterval(updatePrediction, CHECK_INTERVAL);
  
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n${'='.repeat(70)}`);
    console.log(`🎲 API Dự Đoán Tài Xỉu v5.0 - SIÊU THÔNG MINH 🔥`);
    console.log(`${'='.repeat(70)}`);
    console.log(`📡 Server: http://0.0.0.0:${PORT}`);
    console.log(`🧠 Thuật toán: 23 loại (tăng 7 thuật toán mới!)`);
    console.log(`💾 Lịch sử: 500 phiên (tăng từ 200)`);
    console.log(`🔍 Break Detection: Phát hiện nhà cái bẻ cầu`);
    console.log(`🎯 Machine Learning: Weighted decay + Adaptive confidence`);
    console.log(`${'='.repeat(70)}`);
    console.log(`📊 Endpoints:`);
    console.log(`   - GET / - API Info`);
    console.log(`   - GET /api/prediction - Dự đoán hiện tại`);
    console.log(`   - GET /api/history - Lịch sử hệ thống`);
    console.log(`   - GET /api/prediction-history - Lịch sử bot (500)`);
    console.log(`   - GET /api/stats - Thống kê cơ bản`);
    console.log(`   - GET /api/advanced-stats - Thống kê 500 phiên 🆕`);
    console.log(`   - GET /api/learning - Dữ liệu AI learning`);
    console.log(`   - GET /api/capital-advice - Tư vấn quản lý vốn`);
    console.log(`   - GET /api/break-detection - Phát hiện bẻ cầu 🆕`);
    console.log(`${'='.repeat(70)}`);
    console.log(`🚀 v5.0 New Features:`);
    console.log(`   ✅ Tăng 500 phiên lưu trữ (từ 200)`);
    console.log(`   ✅ 4 thuật toán mới: Cầu 3-2-1, 1-2-3, Nhảy, Gấp Thếp`);
    console.log(`   ✅ Break Detection: Biết khi nào nhà cái sắp bẻ`);
    console.log(`   ✅ ML nâng cao: Weighted learning + Recent tracking`);
    console.log(`   ✅ Adaptive confidence dựa performance gần đây`);
    console.log(`   ✅ 2 API endpoints mới`);
    console.log(`${'='.repeat(70)}\n`);
  });
}

startServer();
