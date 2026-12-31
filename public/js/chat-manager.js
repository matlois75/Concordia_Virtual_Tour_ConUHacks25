// Chat panel for Sting, the tour guide. Replies come from the Cloudflare Worker in
// worker/ (it runs a free Workers AI model and holds the system prompt).
const CHAT_API_URL = "https://concordia-tour-chat.mathys-loiselle-ab1.workers.dev/chat";
const CHAT_HISTORY_SENT = 8; // most recent messages sent with each question

const WELCOME_MESSAGE =
  "Hi! I'm Sting, your Concordia University virtual tour guide. Ask me anything about the campus, its buildings, history, or the space you're exploring!";
const DAILY_LIMIT_MESSAGE =
  "I've answered all the questions I can for today. Please come back tomorrow!";
const CONNECTION_ERROR_MESSAGE =
  "Sorry, I'm having trouble connecting right now. Please try again in a moment.";

class ChatManager {
  constructor() {
    this.chatMessages = document.querySelector(".chat-messages");
    this.chatInput = document.querySelector(".chat-input");
    this.sendButton = document.querySelector(".chat-send");
    this.history = []; // {role, content} turns of this conversation
    this.busy = false;
    this.setupEventListeners();
    this.addMessage(WELCOME_MESSAGE, false);
  }

  setupEventListeners() {
    this.sendButton.addEventListener("click", () => this.handleSendMessage());
    this.chatInput.addEventListener("keypress", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        this.handleSendMessage();
      }
    });
  }

  async handleSendMessage() {
    const message = this.chatInput.value.trim();
    if (!message || this.busy) return;

    this.setBusy(true);
    this.addMessage(message, true);
    this.history.push({ role: "user", content: message });
    this.chatInput.value = "";
    this.chatInput.style.height = "auto";
    this.showTypingIndicator();

    try {
      const reply = await this.getStingResponse();
      this.history.push({ role: "assistant", content: reply });
      this.hideTypingIndicator();
      this.addMessage(reply, false);
    } catch (error) {
      console.error("Error getting response:", error);
      // Forget the unanswered question so the next request stays user/assistant alternating.
      this.history.pop();
      this.hideTypingIndicator();
      this.addMessage(error.userMessage || CONNECTION_ERROR_MESSAGE, false);
    } finally {
      this.setBusy(false);
    }
  }

  async getStingResponse() {
    const response = await fetch(CHAT_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: this.history.slice(-CHAT_HISTORY_SENT),
        room: window.location.hash.slice(1),
      }),
    });
    if (response.status === 429) {
      const error = new Error("Daily chat limit reached");
      error.userMessage = DAILY_LIMIT_MESSAGE;
      throw error;
    }
    if (!response.ok) {
      throw new Error(`Chat request failed with status ${response.status}`);
    }
    const data = await response.json();
    if (typeof data.response !== "string" || !data.response) {
      throw new Error("Chat response was empty");
    }
    return data.response;
  }

  setBusy(busy) {
    this.busy = busy;
    this.sendButton.disabled = busy;
  }

  addMessage(text, isUser) {
    const messageDiv = document.createElement("div");
    messageDiv.className = `message ${isUser ? "user-message" : "sting-message"}`;

    if (!isUser) {
      const nameSpan = document.createElement("div");
      nameSpan.className = "message-name";
      nameSpan.textContent = "Sting";
      messageDiv.appendChild(nameSpan);
    }

    const textDiv = document.createElement("div");
    textDiv.className = "message-text";
    textDiv.textContent = text;
    messageDiv.appendChild(textDiv);

    this.chatMessages.appendChild(messageDiv);
    this.scrollToBottom();
  }

  showTypingIndicator() {
    const typingDiv = document.createElement("div");
    typingDiv.className = "typing-indicator";
    typingDiv.textContent = "Sting is typing...";
    this.chatMessages.appendChild(typingDiv);
    this.scrollToBottom();
  }

  hideTypingIndicator() {
    this.chatMessages.querySelector(".typing-indicator")?.remove();
  }

  scrollToBottom() {
    this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  window.chatManager = new ChatManager();
});
