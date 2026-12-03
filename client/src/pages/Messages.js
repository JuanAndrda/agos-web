// Messages.js: chats between a buyer and a farmer, at /messages and /messages/<their id>
// (added Dec 3).
// On a laptop it has two columns: the INBOX (all my conversations) on the left and the open
// CHAT on the right. On a phone only one shows at a time: the inbox, or the chat with a Back link.
// In a chat:
//   - both people can write text messages
//   - the farmer can press "Send offer" (OfferForm.js): "20 kg Tomato at ₱55/kg, pick up at..."
//   - the buyer can Accept or Decline an offer. Accept makes an accepted ORDER (Orders page).
//   - the farmer can Withdraw an offer the buyer hasn't answered yet
// Endpoints (messagesService.js): GET /api/messages, GET and POST /api/messages/with/:otherId,
// POST .../offers and PATCH .../offers/:messageId.
// Real-time: our server sends the live signal "user_<my id>" after every new message, so the
// inbox and the open chat reload by themselves, without pressing anything.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { getConversations, getConversation, sendMessage, answerOffer } from "../services/messagesService";
import { listenForChanges } from "../services/liveService";
import { formatPeso } from "../constants";
import Loading from "../components/Loading";
import ErrorMessage from "../components/ErrorMessage";
import ConfirmDialog from "../components/ConfirmDialog";
import OfferForm from "../components/OfferForm";
import Avatar from "../components/Avatar";

// "2026-12-03T05:30:00.000Z" -> "1:30 PM" today, or "Dec 2" on an older day
function messageTime(text) {
  if (!text) return "Sending...";
  const date = new Date(text);
  const today = new Date().toDateString() === date.toDateString();
  return today
    ? date.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

const OFFER_STATUS = {
  open: "Waiting for the buyer",
  accepted: "Accepted: the order is on the Orders page",
  declined: "Declined by the buyer",
  withdrawn: "Withdrawn by the farmer",
};

// One offer, shown as a card inside the chat
function OfferCard({ message, mine, isBuyer, busy, onAnswer }) {
  const offer = message.offer;
  return (
    <div className={`offer-card offer-${offer.status}`}>
      <span className="offer-label">Offer</span>
      <p className="offer-main">
        {offer.quantityKg} kg {offer.title && offer.title !== offer.crop ? `${offer.title} (${offer.crop})` : offer.crop}
      </p>
      <p className="offer-sum">
        {offer.quantityKg} kg × ₱{formatPeso(offer.pricePerKg)} = <strong>₱{formatPeso(offer.total)}</strong>
      </p>
      <dl className="offer-details">
        {/* Dec 3: the place, the notes and the payment method were chosen from lists.
            Older offers only have the two lines of text. */}
        <div>
          <dt>Pickup location</dt>
          <dd>{offer.pickupLocation || offer.pickupDetails}</dd>
        </div>
        {offer.pickupNotes && (
          <div>
            <dt>Pickup notes</dt>
            <dd>{offer.pickupNotes}</dd>
          </div>
        )}
        <div>
          <dt>Payment method</dt>
          <dd>{offer.paymentMethod || offer.paymentDetails}</dd>
        </div>
      </dl>
      {offer.requestId && <p className="offer-for-request">Answers the buyer's {offer.crop} request</p>}
      <p className="offer-status">{OFFER_STATUS[offer.status]}</p>
      {offer.status === "open" && isBuyer && (
        <div className="offer-actions">
          <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => onAnswer(message, "decline")}>
            Decline
          </button>
          <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => onAnswer(message, "accept")}>
            Accept offer
          </button>
        </div>
      )}
      {offer.status === "open" && mine && (
        <div className="offer-actions">
          <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => onAnswer(message, "withdraw")}>
            Withdraw
          </button>
        </div>
      )}
      {offer.status === "accepted" && (
        <Link to="/orders" className="offer-link">
          See the order →
        </Link>
      )}
    </div>
  );
}

function Messages({ user, notify }) {
  const { otherId } = useParams(); // undefined on /messages (no chat open)
  const [searchParams] = useSearchParams(); // ?offerCrop=Tomato&offerKg=50 from the Demand page
  const isBuyer = user.role === "buyer";

  const [chats, setChats] = useState([]); // the inbox
  const [inboxLoading, setInboxLoading] = useState(true);
  const [inboxError, setInboxError] = useState("");
  const [chat, setChat] = useState(null); // { chatId, other, messages } of the open chat
  const [chatError, setChatError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const [answering, setAnswering] = useState(null); // { message, action } waiting for "Are you sure?"
  const [answerBusy, setAnswerBusy] = useState(false);
  const bottomRef = useRef(null); // an empty <div> under the last message, to scroll to

  // From a buyer request: open the offer box filled in. useMemo keeps the SAME object between
  // renders, so OfferForm doesn't load the listings again on every render.
  const offerCrop = searchParams.get("offerCrop");
  const offerKg = searchParams.get("offerKg");
  const offerRequest = searchParams.get("offerRequest"); // the Demand request this offer answers
  const preset = useMemo(
    () => (offerCrop ? { crop: offerCrop, kg: Number(offerKg) || 1, requestId: offerRequest || null } : null),
    [offerCrop, offerKg, offerRequest]
  );
  useEffect(() => {
    if (preset && !isBuyer) setOfferOpen(true);
  }, [preset, isBuyer]);

  useEffect(() => {
    document.title = "Messages · AgosUgnayan";
  }, []);

  // READ the inbox: GET /api/messages
  useEffect(() => {
    let stale = false;
    getConversations()
      .then((data) => {
        if (!stale) {
          setChats(data);
          setInboxError("");
        }
      })
      .catch((err) => !stale && setInboxError(err.message))
      .finally(() => !stale && setInboxLoading(false));
    return () => {
      stale = true;
    };
  }, [reloadCount]);

  // READ the open chat: GET /api/messages/with/:otherId (also marks it as read)
  useEffect(() => {
    if (!otherId) {
      setChat(null);
      return;
    }
    let stale = false;
    getConversation(otherId)
      .then((data) => {
        if (!stale) {
          setChat(data);
          setChatError("");
        }
        // New messages were just marked as read: tell the top bar (Navbar.js) to update its
        // number. A window event is a simple message between two parts of the page.
        if (data.justRead) window.dispatchEvent(new Event("agos:messages-read"));
      })
      .catch((err) => !stale && setChatError(err.message));
    return () => {
      stale = true;
    };
  }, [otherId, reloadCount]);

  // When a different chat opens, start with an empty text box
  useEffect(() => {
    setText("");
    setChat(null);
  }, [otherId]);

  // REAL-TIME: something of mine changed (a new message or an answered offer): reload
  useEffect(() => listenForChanges("user_" + user.uid, () => setReloadCount((n) => n + 1)), [user.uid]);

  // Scroll to the newest message when the messages change
  const messageCount = chat ? chat.messages.length : 0;
  useEffect(() => {
    if (bottomRef.current) bottomRef.current.scrollIntoView({ block: "end" });
  }, [messageCount, otherId]);

  // CREATE: POST /api/messages/with/:otherId
  // Dec 3 (speed): the message shows in the chat AT ONCE, marked "Sending...", before the server
  // answers (this is called an "optimistic update"). When the server says 201 Created, the
  // message gets its real id. If sending fails, it is taken out again and the text goes back
  // into the box, so nothing is lost.
  async function handleSend(event) {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || sending) return;
    const tempId = "sending-" + Date.now();
    const temp = { id: tempId, type: "text", senderId: user.uid, text: clean, createdAt: null };
    setChat((old) => ({ ...old, messages: [...old.messages, temp] }));
    setText("");
    setSending(true);
    try {
      const saved = await sendMessage(otherId, clean); // { id }
      const now = new Date().toISOString();
      setChat((old) => old && { ...old, messages: old.messages.map((m) => (m.id === tempId ? { ...m, id: saved.id, createdAt: now } : m)) });
      // The server's live signal reloads the inbox and the chat soon after, for both people
    } catch (err) {
      setChat((old) => old && { ...old, messages: old.messages.filter((m) => m.id !== tempId) });
      setText(clean);
      notify(err.message, "error");
    } finally {
      setSending(false);
    }
  }

  // Enter sends, Shift + Enter makes a new line (like most chat apps)
  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) handleSend(event);
  }

  // UPDATE: PATCH .../offers/:messageId, after "Are you sure?"
  async function confirmAnswer() {
    const { message, action } = answering;
    setAnswerBusy(true);
    try {
      await answerOffer(otherId, message.id, action);
      setAnswering(null);
      if (action === "accept") notify("Offer accepted. The order is on your Orders page, with the pickup and payment details.");
      if (action === "decline") notify("Offer declined. You can keep chatting with the farmer.");
      if (action === "withdraw") notify("Offer withdrawn.");
      setReloadCount((n) => n + 1);
    } catch (err) {
      setAnswering(null);
      notify(err.message, "error");
      setReloadCount((n) => n + 1); // show the offer as it is now
    } finally {
      setAnswerBusy(false);
    }
  }

  const ANSWER_TEXT = {
    accept: { title: "Accept this offer?", confirm: "Accept offer", message: "This makes an accepted order. The kilos are taken from the farmer's listing, and you both see each other's contact details on the Orders page." },
    decline: { title: "Decline this offer?", confirm: "Decline", message: "The farmer will see that you declined. You can still message them or ask for a new offer." },
    withdraw: { title: "Withdraw this offer?", confirm: "Withdraw", message: "The buyer can no longer accept it. You can send a new offer anytime." },
  };

  const inbox = (
    <aside className={otherId ? "inbox hide-on-phone" : "inbox"} aria-label="Conversations">
      <h2 className="inbox-title">Conversations</h2>
      {inboxLoading && <Loading text="Loading..." />}
      {inboxError && <ErrorMessage message={inboxError} onRetry={() => setReloadCount((n) => n + 1)} />}
      {!inboxLoading && !inboxError && chats.length === 0 && (
        <p className="empty empty-inline">
          {isBuyer ? "No messages yet. Open a listing and press \"Message farmer\"." : "No messages yet. Buyers can message you from your listings, or answer a buyer on the Demand page."}
        </p>
      )}
      <ul className="inbox-list">
        {chats.map((c) => {
          // The open chat counts as read, even if the inbox loaded a moment before it
          const unread = c.otherId === otherId ? 0 : c.unread;
          return (
          <li key={c.id}>
            <Link to={`/messages/${c.otherId}`} className={c.otherId === otherId ? "inbox-item active" : "inbox-item"} aria-current={c.otherId === otherId ? "page" : undefined}>
              <Avatar name={c.otherName} photoUrl={c.otherPhoto} />
              <span className="inbox-text">
                <span className="inbox-name">
                  {c.otherName} <span className="role-badge">{c.otherRole === "farmer" ? "Farmer" : "Buyer"}</span>
                </span>
                <span className={unread > 0 ? "inbox-last unread" : "inbox-last"}>
                  {c.lastFromMe ? "You: " : ""}
                  {c.lastMessage}
                </span>
              </span>
              <span className="inbox-meta">
                <span className="muted small">{messageTime(c.lastAt)}</span>
                {unread > 0 && (
                  <span className="unread-count" aria-label={`${unread} unread`}>
                    {unread}
                  </span>
                )}
              </span>
            </Link>
          </li>
          );
        })}
      </ul>
    </aside>
  );

  let chatPane;
  if (!otherId) {
    chatPane = (
      <div className="chat chat-empty hide-on-phone">
        <p>Choose a conversation on the left.</p>
      </div>
    );
  } else if (chatError) {
    chatPane = (
      <div className="chat">
        <Link to="/messages" className="back-link">
          ← All conversations
        </Link>
        <ErrorMessage message={chatError} onRetry={() => setReloadCount((n) => n + 1)} />
      </div>
    );
  } else if (!chat) {
    chatPane = (
      <div className="chat">
        <Loading text="Loading the conversation..." />
      </div>
    );
  } else {
    chatPane = (
      <div className="chat">
        <div className="chat-head">
          <Link to="/messages" className="chat-back" aria-label="All conversations">
            ←
          </Link>
          <Avatar name={chat.other.name} photoUrl={chat.other.photoUrl} />
          <div className="chat-head-text">
            {chat.other.role === "farmer" ? (
              <Link to={`/farmers/${chat.other.id}`} className="chat-name">
                {chat.other.name}
              </Link>
            ) : (
              <span className="chat-name">{chat.other.name}</span>
            )}
            <span className="muted small">{chat.other.role === "farmer" ? "Farmer" : "Buyer"}</span>
          </div>
          {!isBuyer && (
            <button type="button" className="btn btn-primary btn-small" onClick={() => setOfferOpen(true)}>
              Send offer
            </button>
          )}
        </div>

        {/* aria-live: screen readers read new messages out loud when they arrive */}
        <ol className="chat-messages" aria-live="polite">
          {chat.messages.length === 0 && (
            <li className="chat-hint">
              Say hello to {chat.other.name}! {isBuyer ? "Ask about the crop, the kilos or the pickup." : "You can also send an offer from one of your listings."}
            </li>
          )}
          {chat.messages.map((m) => {
            const mine = m.senderId === user.uid;
            // An automatic line about an order (accepted, declined, cancelled, kilos changed):
            // a small grey line in the middle, not a bubble, so it doesn't look like someone typed it.
            if (m.type === "notice") {
              return (
                <li key={m.id} className="chat-notice">
                  <Link to="/orders">{m.text}</Link>
                  <span className="bubble-time">{messageTime(m.createdAt)}</span>
                </li>
              );
            }
            return (
              <li key={m.id} className={(mine ? "bubble-row mine" : "bubble-row") + (m.createdAt ? "" : " sending")}>
                {m.type === "offer" ? (
                  <OfferCard message={m} mine={mine} isBuyer={isBuyer} busy={answerBusy} onAnswer={(message, action) => setAnswering({ message, action })} />
                ) : (
                  <p className="bubble">{m.text}</p>
                )}
                <span className="bubble-time">{messageTime(m.createdAt)}</span>
              </li>
            );
          })}
          <li ref={bottomRef} className="chat-end" aria-hidden="true"></li>
        </ol>

        <form className="chat-input" onSubmit={handleSend}>
          <label htmlFor="chat-text" className="visually-hidden">
            Message to {chat.other.name}
          </label>
          <textarea id="chat-text" rows="1" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={handleKeyDown} placeholder={`Message ${chat.other.name}...`} />
          <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()}>
            Send
          </button>
        </form>
      </div>
    );
  }

  return (
    <section>
      <div className="page-header messages-header">
        <div>
          <h1>Messages</h1>
          <p>{isBuyer ? "Talk with farmers about their crops. Farmers can send you offers here." : "Talk with buyers, and send them offers from your listings."}</p>
        </div>
      </div>

      <div className="messages-layout">
        {inbox}
        {chatPane}
      </div>

      {!isBuyer && chat && (
        <OfferForm
          open={offerOpen}
          buyer={chat.other}
          preset={preset}
          onClose={() => setOfferOpen(false)}
          onSent={() => {
            setOfferOpen(false);
            notify(`Offer sent to ${chat.other.name}.`);
            setReloadCount((n) => n + 1);
          }}
        />
      )}

      <ConfirmDialog
        open={answering !== null}
        title={answering ? ANSWER_TEXT[answering.action].title : ""}
        message={answering ? ANSWER_TEXT[answering.action].message : ""}
        confirmText={answering ? ANSWER_TEXT[answering.action].confirm : ""}
        cancelText="Go back"
        danger={answering ? answering.action !== "accept" : false}
        busy={answerBusy}
        onConfirm={confirmAnswer}
        onCancel={() => setAnswering(null)}
      />
    </section>
  );
}

export default Messages;
