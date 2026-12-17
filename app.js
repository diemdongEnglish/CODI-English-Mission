const PRACTICE_MINUTES = 50;
const TERM_LABELS = {
  'midterm-1': 'Giữa kỳ I',
  'midterm-2': 'Giữa kỳ II',
  'final-1': 'Cuối kỳ I',
  'final-2': 'Cuối kỳ II'
};

const ui = Object.fromEntries([
  'exam-list', 'term-filter', 'exam-count', 'quiz-shell', 'quiz-term', 'quiz-name',
  'timer', 'timer-box', 'question-section', 'question-progress', 'audio-panel',
  'exam-audio', 'passage-panel', 'question-context', 'question-kicker',
  'question-prompt', 'answer-options', 'prev-question', 'next-question',
  'submit-quiz', 'question-dots', 'question-map', 'answered-count',
  'answer-progress', 'integrity-status', 'result-modal', 'result-score',
  'result-detail', 'result-integrity', 'answer-review', 'finish-review',
  'close-result', 'exit-quiz'
].map((id) => [id, document.getElementById(id)]));
ui['result-title'] = document.getElementById('result-title');

let exams = [];
let currentExam = null;
let currentIndex = 0;
let answers = new Map();
let strikes = 0;
let timerId = null;
let remainingSeconds = 0;
let attemptActive = false;
let blurWasCounted = false;
let lastIntegrityAt = 0;
let resumeAudioOnReturn = false;
let exitLimit = 0;
let warningShown = false;
let banTimerId = null;

const BAN_STORAGE_KEY = 'codiIntegrityBan';
const BAN_COUNT_KEY = 'codiIntegrityViolationCount';

function getStoredBanSeconds() {
  const storedUntil = Number(localStorage.getItem(BAN_STORAGE_KEY) || 0);
  return Math.max(0, Math.ceil((storedUntil - Date.now()) / 1000));
}

function showBanOverlay(secondsOverride) {
  const overlay = document.getElementById('ban-overlay');
  const countdown = document.getElementById('ban-countdown');
  if (!overlay || !countdown) return;
  let seconds = Number.isFinite(secondsOverride) ? secondsOverride : getStoredBanSeconds();
  if (seconds <= 0) return;
  overlay.classList.remove('is-hidden');
  const render = () => {
    countdown.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  };
  render();
  if (banTimerId) window.clearInterval(banTimerId);
  banTimerId = window.setInterval(() => {
    seconds = Math.max(0, Math.ceil((Number(localStorage.getItem(BAN_STORAGE_KEY) || 0) - Date.now()) / 1000));
    render();
    if (seconds <= 0) {
      window.clearInterval(banTimerId);
      banTimerId = null;
      overlay.classList.add('is-hidden');
      localStorage.removeItem(BAN_STORAGE_KEY);
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
  }, 1000);
}

async function loadExams() {
  try {
    const response = await fetch('data/exams.json');
    if (!response.ok) throw new Error(`Could not load exams (${response.status})`);
    const payload = await response.json();
    if (!Array.isArray(payload) || payload.length === 0) throw new Error('Exam list is empty');
    exams = payload;
    ui['exam-count'].textContent = String(exams.length);
    renderExamList();
  } catch (error) {
    ui['exam-list'].innerHTML = '<p class="empty-message">Không tải được dữ liệu đề thi. Hãy chạy website qua máy chủ cục bộ hoặc GitHub Pages.</p>';
    console.error('Exam data loading failed:', error);
  }
}

function renderExamList() {
  const filter = ui['term-filter'].value;
  const visible = exams.filter((exam) => filter === 'all' || exam.termId === filter);
  if (!visible.length) {
    ui['exam-list'].innerHTML = '<p class="empty-message">Chưa có đề thi cho kỳ này.</p>';
    return;
  }

  ui['exam-list'].innerHTML = visible.map((exam) => `
    <article class="exam-card">
      <div class="exam-card-top"><span class="term-chip">${escapeHtml(TERM_LABELS[exam.termId] || exam.term)}</span><span class="exam-year">${escapeHtml(exam.year)}</span></div>
      <h3>${escapeHtml(TERM_LABELS[exam.termId] || exam.term)} · Mã đề ${escapeHtml(exam.code)}</h3>
      <p>${exam.questions.length} câu · Có audio nghe · Tự chấm điểm</p>
      <div class="exam-meta"><span>Mã đề ${escapeHtml(exam.code)}</span><span>${PRACTICE_MINUTES} phút</span></div>
      <button class="exam-card-button" type="button" data-exam-id="${escapeHtml(exam.id)}">Bắt đầu luyện đề <span aria-hidden="true">→</span></button>
    </article>
  `).join('');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function conciseOptionText(text, question) {
  let value = String(text ?? '').replace(/\b([A-Za-z])\s+(?=[A-Za-z]\b)/g, '$1').trim();
  if (value.length <= 220) return value;

  if (/blank\s*\(\d+\)/i.test(question.prompt || '') || /blank/i.test(question.prompt || '')) {
    return value.split(/\s+/)[0] || value;
  }

  const markers = [
    /\bDISCOVER THE\b/i, /\bCONNECT YOUR\b/i, /\bLifelong learning\b/i,
    /\bHow to find\b/i, /\bWhat is a part-time job\b/i,
    /\bA letter of application\b/i, /\bFirst of all\b/i,
    /\bFor centuries\b/i, /\bYoung workers\b/i,
    /\bVirtual classes\b/i, /\bUnderstanding ChatGPT\b/i
  ];
  for (const marker of markers) {
    const match = marker.exec(value);
    if (match && match.index > 8) value = value.slice(0, match.index).trim();
  }
  value = value.replace(/[.!?]+$/, '').trim();
  return value.length > 220 ? value.slice(0, 217).trimEnd() + '...' : value;
}

async function startExam(examId) {
  const activeBanSeconds = getStoredBanSeconds();
  if (activeBanSeconds > 0) {
    showBanOverlay(activeBanSeconds);
    return;
  }
  currentExam = exams.find((exam) => exam.id === examId);
  if (!currentExam) return;
  currentIndex = 0;
  answers = new Map();
  strikes = 0;
  remainingSeconds = PRACTICE_MINUTES * 60;
  attemptActive = true;
  blurWasCounted = false;
  lastIntegrityAt = 0;
  resumeAudioOnReturn = false;
  exitLimit = Math.floor(Math.random() * 11) + 10;
  warningShown = false;
  if (document.documentElement.requestFullscreen) {
    try {
      await document.documentElement.requestFullscreen();
    } catch (error) {
      console.warn('Could not enter fullscreen; the practice attempt will continue:', error);
    }
  }
  ui['quiz-term'].textContent = `${TERM_LABELS[currentExam.termId] || currentExam.term} · ${currentExam.year}`;
  ui['quiz-name'].textContent = `Mã đề ${currentExam.code}`;
  ui['exam-audio'].pause();
  ui['exam-audio'].removeAttribute('src');
  if (currentExam.audio) {
    ui['exam-audio'].src = currentExam.audio;
    ui['audio-panel'].classList.remove('is-hidden');
  } else {
    ui['audio-panel'].classList.add('is-hidden');
  }
  document.querySelector('main').classList.add('is-hidden');
  document.querySelector('.site-header').classList.add('is-hidden');
  document.querySelector('.site-footer').classList.add('is-hidden');
  ui['quiz-shell'].classList.remove('is-hidden');
  window.scrollTo(0, 0);
  renderQuestion();
  updateClock();
  timerId = window.setInterval(() => {
    remainingSeconds -= 1;
    updateClock();
    if (remainingSeconds <= 0) submitExam(true);
  }, 1000);
}

function updateClock() {
  const minutes = Math.floor(Math.max(remainingSeconds, 0) / 60);
  const seconds = Math.max(remainingSeconds, 0) % 60;
  ui.timer.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  ui['timer-box'].classList.toggle('timer-warning', remainingSeconds <= 300);
}

function renderQuestion() {
  const question = currentExam.questions[currentIndex];
  if (!question) return;
  ui['question-progress'].textContent = `CÂU ${currentIndex + 1} / ${currentExam.questions.length}`;
  ui['question-section'].textContent = question.section || 'QUESTION';
  ui['question-kicker'].textContent = `${question.section || 'QUESTION'} · QUESTION ${question.number}`;
  ui['question-prompt'].textContent = question.prompt;

  if (question.context) {
    ui['question-context'].textContent = question.context;
    ui['passage-panel'].classList.remove('is-hidden');
  } else {
    ui['passage-panel'].classList.add('is-hidden');
  }

  const selected = answers.get(question.number);
  if (question.options?.length) {
    ui['answer-options'].innerHTML = question.options.map((option, index) => {
      const value = option.label || String.fromCharCode(65 + index);
      const isSelected = selected === value;
      const displayText = conciseOptionText(option.text, question);
      return `<button type="button" class="answer-option${isSelected ? ' is-selected' : ''}" data-answer="${escapeHtml(value)}" aria-pressed="${isSelected}">
        <span class="option-letter">${escapeHtml(value)}</span><span>${escapeHtml(displayText)}</span>
      </button>`;
    }).join('');
  } else {
    ui['answer-options'].innerHTML = `<label class="sr-only" for="written-answer">Câu trả lời câu ${question.number}</label><input class="answer-input" id="written-answer" type="text" autocomplete="off" placeholder="Nhập câu trả lời..." value="${escapeHtml(selected || '')}">`;
  }

  ui['prev-question'].disabled = currentIndex === 0;
  ui['prev-question'].style.opacity = currentIndex === 0 ? '.45' : '1';
  const isLast = currentIndex === currentExam.questions.length - 1;
  ui['next-question'].classList.toggle('is-hidden', isLast);
  ui['submit-quiz'].classList.toggle('is-hidden', !isLast);
  renderQuestionIndicators();
  updateAnswerProgress();
}

function renderQuestionIndicators() {
  ui['question-dots'].innerHTML = currentExam.questions.map((question, index) =>
    `<button type="button" class="question-dot${index === currentIndex ? ' is-current' : ''}${answers.has(question.number) ? ' is-answered' : ''}" data-question-index="${index}" aria-label="Đi đến câu ${question.number}"></button>`
  ).join('');
  ui['question-map'].innerHTML = currentExam.questions.map((question, index) =>
    `<button type="button" class="map-item${index === currentIndex ? ' is-current' : ''}${answers.has(question.number) ? ' is-answered' : ''}" data-question-index="${index}" aria-label="Đi đến câu ${question.number}">${question.number}</button>`
  ).join('');
}

function updateAnswerProgress() {
  const total = currentExam.questions.length;
  const count = answers.size;
  ui['answered-count'].textContent = `${count} / ${total} câu đã trả lời`;
  ui['answer-progress'].style.width = `${total ? count / total * 100 : 0}%`;
  ui['integrity-status'].classList.toggle('has-flags', strikes > 0);
  ui['integrity-status'].innerHTML = strikes
    ? `<span>!</span><span>Đã ghi nhận ${strikes} lần rời trang / mất toàn màn hình</span>`
    : '<span>✓</span><span>Chưa ghi nhận rời tab</span>';
}

function storeCurrentAnswer(value) {
  const question = currentExam.questions[currentIndex];
  if (!question || !value) answers.delete(question.number);
  else answers.set(question.number, value);
  renderQuestionIndicators();
  updateAnswerProgress();
}

function recordIntegrityEvent() {
  if (!attemptActive) return;
  const now = Date.now();
  if (now - lastIntegrityAt < 1200) return;
  lastIntegrityAt = now;
  strikes += 1;
  updateAnswerProgress();
  if (!warningShown && strikes >= Math.max(1, exitLimit - 3)) {
    warningShown = true;
    showIntegrityWarning(exitLimit - strikes);
  }
  if (strikes >= exitLimit) cancelExamForExits();
}

function cancelExamForExits() {
  if (!attemptActive) return;
  attemptActive = false;
  window.clearInterval(timerId);
  timerId = null;
  resumeAudioOnReturn = false;
  ui['exam-audio'].pause();
  document.getElementById('integrity-warning')?.classList.add('is-hidden');
  const previousCount = Number(localStorage.getItem(BAN_COUNT_KEY) || 0);
  const seconds = Math.min(360, 120 + previousCount * 30);
  localStorage.setItem(BAN_COUNT_KEY, String(previousCount + 1));
  localStorage.setItem(BAN_STORAGE_KEY, String(Date.now() + seconds * 1000));
  showBanOverlay(seconds);
}

function showIntegrityWarning(remaining) {
  const warning = document.getElementById('integrity-warning');
  const copy = document.getElementById('integrity-warning-copy');
  if (!warning || !copy) return;
  copy.textContent = `Bạn còn ${remaining} lần rời trang trước khi bài thi bị hủy. Hãy quay lại làm bài nghiêm túc và không tiếp tục thao tác rời trang.`;
  warning.classList.remove('is-hidden');
}

function normalizedAnswer(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function checkAnswer(question, answer) {
  const accepted = Array.isArray(question.answer) ? question.answer : [question.answer];
  const actual = normalizedAnswer(answer);
  return accepted.some((value) => normalizedAnswer(value) === actual);
}

function scoreEncouragement(score) {
  if (score >= 9) {
    return ['Xuất sắc!', 'Chúc mừng bạn — kết quả rất tuyệt! Hãy giữ phong độ này nhé.'];
  }
  if (score >= 7) {
    return ['Làm tốt lắm!', 'Bạn đã nắm khá chắc đề. Ôn thêm vài điểm yếu và thành tích sẽ còn cao hơn.'];
  }
  if (score >= 5) {
    return ['Tiến bộ rồi!', 'Bạn đang đi đúng hướng. Hãy xem lại đáp án và luyện thêm một lượt nữa nhé.'];
  }
  if (score >= 3) {
    return ['Cố gắng thêm nhé!', 'Mỗi lượt làm là một bước tiến. Đừng nản — xem kỹ phần sai rồi thử lại.'];
  }
  return ['Đừng nản!', 'Khởi đầu chưa như ý nhưng bạn hoàn toàn có thể cải thiện. Ôn lại bài và làm lại nhé.'];
}

function submitExam(expired = false) {
  if (!attemptActive) return;
  attemptActive = false;
  window.clearInterval(timerId);
  timerId = null;
  ui['exam-audio'].pause();

  const correctCount = currentExam.questions.reduce((count, question) =>
    count + (checkAnswer(question, answers.get(question.number)) ? 1 : 0), 0);
  const score = (correctCount / currentExam.questions.length) * 10;
  const [resultTitle, encouragement] = scoreEncouragement(score);
  ui['result-score'].textContent = score.toFixed(1);
  ui['result-title'].textContent = resultTitle;
  ui['result-detail'].textContent = `${encouragement} ${correctCount} / ${currentExam.questions.length} câu đúng${expired ? ' · Hết giờ, bài đã được nộp tự động.' : ' · Đã hoàn thành bài luyện.'}`;
  ui['result-integrity'].textContent = strikes
    ? `Có ${strikes} lần rời tab hoặc thoát toàn màn hình được ghi nhận trong lượt này. Đây chỉ là tín hiệu trên thiết bị, không phải kết luận gian lận.`
    : 'Không ghi nhận lần rời tab hoặc thoát toàn màn hình nào.';
  ui['result-integrity'].classList.toggle('has-flags', strikes > 0);
  ui['answer-review'].innerHTML = currentExam.questions.map((question) => {
    const response = answers.get(question.number);
    const correct = checkAnswer(question, response);
    const expected = Array.isArray(question.answer) ? question.answer.join(' / ') : question.answer;
    return `<article class="review-item ${correct ? 'is-correct' : 'is-wrong'}">
      <strong>Câu ${question.number} · ${correct ? 'Đúng' : 'Chưa đúng'}</strong>
      <span>${response ? `Bạn chọn: ${escapeHtml(response)} · ` : 'Chưa trả lời · '}</span><span class="review-answer">Đáp án: ${escapeHtml(expected)}</span>
    </article>`;
  }).join('');
  ui['result-modal'].classList.remove('is-hidden');
  ui['close-result'].focus();
}

function returnToList() {
  resumeAudioOnReturn = false;
  ui['result-modal'].classList.add('is-hidden');
  ui['quiz-shell'].classList.add('is-hidden');
  document.querySelector('main').classList.remove('is-hidden');
  document.querySelector('.site-header').classList.remove('is-hidden');
  document.querySelector('.site-footer').classList.remove('is-hidden');
  currentExam = null;
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch((error) => {
      console.warn('Could not leave fullscreen after the practice attempt:', error);
    });
  }
  window.scrollTo(0, 0);
}

ui['term-filter'].addEventListener('change', renderExamList);
ui['exam-list'].addEventListener('click', (event) => {
  const button = event.target.closest('[data-exam-id]');
  if (button) startExam(button.dataset.examId);
});
ui['answer-options'].addEventListener('click', (event) => {
  const option = event.target.closest('[data-answer]');
  if (option) {
    storeCurrentAnswer(option.dataset.answer);
    renderQuestion();
  }
});
ui['answer-options'].addEventListener('input', (event) => {
  if (event.target.matches('.answer-input')) storeCurrentAnswer(event.target.value.trim());
});
ui['prev-question'].addEventListener('click', () => {
  if (currentIndex > 0) { currentIndex -= 1; renderQuestion(); }
});
ui['next-question'].addEventListener('click', () => {
  if (currentIndex < currentExam.questions.length - 1) { currentIndex += 1; renderQuestion(); }
});
ui['submit-quiz'].addEventListener('click', () => submitExam(false));
ui['question-dots'].addEventListener('click', (event) => {
  const button = event.target.closest('[data-question-index]');
  if (button) { currentIndex = Number(button.dataset.questionIndex); renderQuestion(); }
});
ui['question-map'].addEventListener('click', (event) => {
  const button = event.target.closest('[data-question-index]');
  if (button) { currentIndex = Number(button.dataset.questionIndex); renderQuestion(); }
});
ui['exit-quiz'].addEventListener('click', (event) => {
  if (!currentExam) return;
  event.preventDefault();
  document.getElementById('quit-confirm-modal')?.classList.remove('is-hidden');
});
ui['close-result'].addEventListener('click', () => ui['result-modal'].classList.add('is-hidden'));
ui['finish-review'].addEventListener('click', returnToList);
document.getElementById('integrity-warning-close')?.addEventListener('click', () => {
  document.getElementById('integrity-warning')?.classList.add('is-hidden');
});
document.getElementById('integrity-warning-home')?.addEventListener('click', () => {
  window.location.href = './';
});
document.getElementById('ban-home')?.addEventListener('click', () => {
  document.getElementById('ban-overlay')?.classList.add('is-hidden');
  window.location.href = './';
});
document.getElementById('quiz-home')?.addEventListener('click', () => {
  document.getElementById('quit-confirm-modal')?.classList.remove('is-hidden');
});
document.getElementById('quit-confirm-cancel')?.addEventListener('click', () => {
  document.getElementById('quit-confirm-modal')?.classList.add('is-hidden');
});
document.getElementById('quit-confirm-submit')?.addEventListener('click', () => {
  attemptActive = false;
  window.clearInterval(timerId);
  timerId = null;
  ui['exam-audio'].pause();
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  window.location.href = './';
});
ui['result-modal'].addEventListener('click', (event) => {
  if (event.target === ui['result-modal']) ui['result-modal'].classList.add('is-hidden');
});

document.addEventListener('visibilitychange', () => {
  if (!attemptActive) return;
  if (document.visibilityState === 'hidden') {
    resumeAudioOnReturn = !ui['exam-audio'].paused;
    if (resumeAudioOnReturn) ui['exam-audio'].pause();
    recordIntegrityEvent();
  } else if (resumeAudioOnReturn) {
    resumeAudioOnReturn = false;
    ui['exam-audio'].play().catch(() => {});
  }
});
document.addEventListener('contextmenu', (event) => {
  if (attemptActive) event.preventDefault();
});
document.addEventListener('copy', (event) => {
  if (attemptActive) event.preventDefault();
});
document.addEventListener('cut', (event) => {
  if (attemptActive) event.preventDefault();
});
document.addEventListener('dragstart', (event) => {
  if (attemptActive) event.preventDefault();
});
document.addEventListener('keydown', (event) => {
  if (!attemptActive) return;
  const key = event.key.toLowerCase();
  const modifier = event.ctrlKey || event.metaKey;
  const developerToolsShortcut = event.key === 'F12'
    || (modifier && ['u', 's'].includes(key))
    || (modifier && event.shiftKey && ['i', 'j', 'c'].includes(key))
    || (modifier && event.shiftKey && key === 's')
    || (modifier && ['p', 'a', 'k'].includes(key))
    || (event.altKey && key === 'f');
  if (developerToolsShortcut) {
    event.preventDefault();
    recordIntegrityEvent();
  }
  if (event.key === 'PrintScreen') {
    event.preventDefault();
    recordIntegrityEvent();
  }
});
document.addEventListener('selectstart', (event) => {
  if (attemptActive) event.preventDefault();
});
window.addEventListener('blur', () => {
  if (attemptActive && !blurWasCounted) {
    resumeAudioOnReturn = resumeAudioOnReturn || !ui['exam-audio'].paused;
    if (resumeAudioOnReturn) ui['exam-audio'].pause();
    blurWasCounted = true;
    recordIntegrityEvent();
  }
});
window.addEventListener('focus', () => {
  blurWasCounted = false;
  if (attemptActive && resumeAudioOnReturn) {
    resumeAudioOnReturn = false;
    ui['exam-audio'].play().catch(() => {});
  }
});
document.addEventListener('fullscreenchange', () => {
  if (attemptActive && !document.fullscreenElement) recordIntegrityEvent();
});
window.addEventListener('beforeunload', (event) => {
  if (!attemptActive) return;
  recordIntegrityEvent();
  event.preventDefault();
  event.returnValue = '';
});

loadExams();
