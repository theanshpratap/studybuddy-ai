// StudyBuddy AI — frontend logic
// Talks to the FastAPI backend at /api/chat (SSE streaming) and /api/quiz (JSON).

const state = {
  mode: "tutor",
  chatHistory: [], // {role, content}
  quiz: null,      // {questions: [...]}
  answers: {},      // index -> selected option index
};

// ---------- Elements ----------
const modeButtons = document.querySelectorAll(".mode-btn");
const tutorPanel = document.getElementById("tutor-panel");
const quizPanel = document.getElementById("quiz-panel");
const quizOnlyFields = document.querySelectorAll(".quiz-only");

const subjectSelect = document.getElementById("subject-select");
const customSubjectField = document.getElementById("custom-subject-field");
const customSubjectInput = document.getElementById("custom-subject");
const topicInput = document.getElementById("topic-input");
const difficultySelect = document.getElementById("difficulty-select");
const numQuestionsSelect = document.getElementById("num-questions-select");
const generateQuizBtn = document.getElementById("generate-quiz-btn");

const chatLog = document.getElementById("chat-log");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");

const quizEmpty = document.getElementById("quiz-empty");
const quizLoading = document.getElementById("quiz-loading");
const quizBody = document.getElementById("quiz-body");
const quizResults = document.getElementById("quiz-results");

// ---------- Helpers ----------
function currentSubject() {
  if (subjectSelect.value === "__custom") {
    return customSubjectInput.value.trim() || "General Knowledge";
  }
  return subjectSelect.value;
}

function currentTopic() {
  return topicInput.value.trim() || "general concepts";
}

subjectSelect.addEventListener("change", () => {
  customSubjectField.hidden = subjectSelect.value !== "__custom";
});

// ---------- Mode switching ----------
modeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    modeButtons.forEach((b) => {
      b.classList.remove("active");
      b.setAttribute("aria-selected", "false");
    });
    btn.classList.add("active");
    btn.setAttribute("aria-selected", "true");
    state.mode = btn.dataset.mode;

    const isQuiz = state.mode === "quiz";
    tutorPanel.hidden = isQuiz;
    quizPanel.hidden = !isQuiz;
    quizOnlyFields.forEach((f) => (f.hidden = !isQuiz));
  });
});

// ---------- Tutor chat (streaming) ----------
chatInput.addEventListener("input", () => {
  chatInput.style.height = "auto";
  chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + "px";
});

chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    chatForm.requestSubmit();
  }
});

function appendMessage(role, text) {
  const wrap = document.createElement("div");
  wrap.className = `msg msg-${role}`;
  const bubble = document.createElement("div");
  bubble.className = "msg-bubble";
  bubble.textContent = text;
  wrap.appendChild(bubble);
  chatLog.appendChild(wrap);
  chatLog.scrollTop = chatLog.scrollHeight;
  return bubble;
}

chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const question = chatInput.value.trim();
  if (!question) return;

  appendMessage("user", question);
  state.chatHistory.push({ role: "user", content: question });
  chatInput.value = "";
  chatInput.style.height = "auto";
  sendBtn.disabled = true;

  const assistantBubble = appendMessage("assistant", "");
  assistantBubble.classList.add("streaming");
  let fullText = "";

  try {
    const resp = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: state.chatHistory,
        subject: currentSubject(),
      }),
    });

    if (!resp.ok || !resp.body) {
      throw new Error(`Server responded ${resp.status}`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n\n");
      buffer = lines.pop(); // keep incomplete chunk

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const jsonStr = line.slice(6);
        let payload;
        try {
          payload = JSON.parse(jsonStr);
        } catch {
          continue;
        }
        if (payload.error) {
          throw new Error(payload.error);
        }
        if (payload.delta) {
          fullText += payload.delta;
          assistantBubble.textContent = fullText;
          chatLog.scrollTop = chatLog.scrollHeight;
        }
      }
    }

    state.chatHistory.push({ role: "assistant", content: fullText });
  } catch (err) {
    fullText = fullText || "Sorry — I hit an error reaching the AI model. Please check the server is configured with a valid API key and try again.";
    assistantBubble.textContent = fullText;
    console.error(err);
  } finally {
    assistantBubble.classList.remove("streaming");
    sendBtn.disabled = false;
  }
});

// ---------- Quiz ----------
generateQuizBtn.addEventListener("click", async () => {
  quizEmpty.hidden = true;
  quizResults.hidden = true;
  quizBody.hidden = true;
  quizLoading.hidden = false;
  generateQuizBtn.disabled = true;
  state.answers = {};

  try {
    const resp = await fetch("/api/quiz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject: currentSubject(),
        topic: currentTopic(),
        difficulty: difficultySelect.value,
        num_questions: parseInt(numQuestionsSelect.value, 10),
      }),
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.detail || `Server responded ${resp.status}`);
    }

    const data = await resp.json();
    state.quiz = data;
    renderQuiz(data);
  } catch (err) {
    quizBody.innerHTML = `<p style="color: var(--wrong)">Couldn't generate a quiz: ${escapeHtml(err.message)}</p>`;
    quizBody.hidden = false;
  } finally {
    quizLoading.hidden = true;
    generateQuizBtn.disabled = false;
  }
});

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function renderQuiz(data) {
  quizBody.innerHTML = "";
  quizResults.hidden = true;

  data.questions.forEach((q, qIndex) => {
    const qDiv = document.createElement("div");
    qDiv.className = "quiz-question";

    qDiv.innerHTML = `
      <div class="quiz-q-num">Question ${qIndex + 1} of ${data.questions.length}</div>
      <div class="quiz-q-text"></div>
      <div class="quiz-options"></div>
      <div class="quiz-explanation"></div>
    `;
    qDiv.querySelector(".quiz-q-text").textContent = q.question;

    const optionsDiv = qDiv.querySelector(".quiz-options");
    q.options.forEach((opt, oIndex) => {
      const label = document.createElement("label");
      label.className = "quiz-option";
      label.innerHTML = `<input type="radio" name="q${qIndex}" value="${oIndex}" /> <span></span>`;
      label.querySelector("span").textContent = opt;
      label.addEventListener("click", () => {
        state.answers[qIndex] = oIndex;
        optionsDiv.querySelectorAll(".quiz-option").forEach((el) => el.classList.remove("selected"));
        label.classList.add("selected");
      });
      optionsDiv.appendChild(label);
    });

    qDiv.querySelector(".quiz-explanation").textContent = q.explanation || "";
    quizBody.appendChild(qDiv);
  });

  const actions = document.createElement("div");
  actions.className = "quiz-actions";
  actions.innerHTML = `<button class="btn-primary" id="submit-quiz-btn">Submit answers</button>`;
  quizBody.appendChild(actions);

  document.getElementById("submit-quiz-btn").addEventListener("click", gradeQuiz);

  quizBody.hidden = false;
}

function gradeQuiz() {
  if (!state.quiz) return;
  let correct = 0;

  state.quiz.questions.forEach((q, qIndex) => {
    const qDiv = quizBody.querySelectorAll(".quiz-question")[qIndex];
    const options = qDiv.querySelectorAll(".quiz-option");
    const explanation = qDiv.querySelector(".quiz-explanation");
    const chosen = state.answers[qIndex];

    options.forEach((el, oIndex) => {
      el.style.pointerEvents = "none";
      if (oIndex === q.correct_index) el.classList.add("correct");
      else if (oIndex === chosen) el.classList.add("incorrect");
    });

    explanation.classList.add("visible");
    if (chosen === q.correct_index) correct += 1;
  });

  const total = state.quiz.questions.length;
  quizResults.hidden = false;
  quizResults.innerHTML = `
    <div class="quiz-score">
      <p class="quiz-score-num">${correct} / ${total}</p>
      <p class="quiz-score-label">${correct === total ? "Perfect score — nice work." : "Review the explanations above, then try another quiz."}</p>
      <button class="btn-primary" id="retry-quiz-btn">New quiz</button>
    </div>
  `;
  document.getElementById("retry-quiz-btn").addEventListener("click", () => {
    quizResults.hidden = true;
    quizBody.hidden = true;
    quizEmpty.hidden = false;
  });

  document.getElementById("submit-quiz-btn").disabled = true;
  quizResults.scrollIntoView({ behavior: "smooth", block: "center" });
}
