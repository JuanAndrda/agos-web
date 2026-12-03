// App.js: the top of our app. It has two jobs:
// 1. It remembers WHO is logged in (user), WHAT is in the buyer's cart (cart) and the pop-up
//    message at the bottom of the screen (toast) with useState, and passes them down to the
//    pages as PROPS, like <Marketplace user={user} />.
//    The cart is also saved in the browser (localStorage), so a page reload doesn't empty it.
// 2. The routes: it decides which page shows for each URL, like the React lesson.
import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import "./App.css";
import { auth, firebaseReady } from "./firebase";
import { getProfile } from "./services/authService";
import { userPhotoUrl } from "./services/profileService";
import MainLayout from "./layouts/MainLayout";
import ProtectedRoute from "./components/ProtectedRoute";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import MarketPrices from "./pages/MarketPrices";
import CropDetails from "./pages/CropDetails";
import Marketplace from "./pages/Marketplace";
import MyListings from "./pages/MyListings";
import Cart from "./pages/Cart";
import Orders from "./pages/Orders";
import Dashboard from "./pages/Dashboard";
import ListingDetails from "./pages/ListingDetails";
import FarmerProfile from "./pages/FarmerProfile";
import Following from "./pages/Following";
import Requests from "./pages/Requests";
import Demand from "./pages/Demand";
import Messages from "./pages/Messages";
import NotFound from "./pages/NotFound";
import Notifications from "./pages/Notifications";
import EditProfile from "./pages/EditProfile";
import Loading from "./components/Loading";

// The cart is saved in the browser's localStorage, one cart per person: "agos-cart-<their uid>".
// localStorage only keeps text, so we save the cart as JSON text and read it back with JSON.parse.
function cartKey(uid) {
  return "agos-cart-" + uid;
}

function loadSavedCart(uid) {
  try {
    const saved = localStorage.getItem(cartKey(uid));
    return saved ? JSON.parse(saved) : [];
  } catch {
    return []; // the browser blocked localStorage, or the saved text is broken: start empty
  }
}

function App() {
  const [user, setUser] = useState(null); // null = nobody is logged in. Else { uid, email, name, role, photoUrl }
  const [checkingLogin, setCheckingLogin] = useState(true); // true until Firebase tells us who it is
  // The buyer's cart. Each item: { listing: { id, crop, pricePerKg, ... }, quantityKg: 5 }
  // It lives here in React state, and a copy is saved in localStorage (see the useEffect below).
  const [cart, setCart] = useState([]);
  // The pop-up message after an action (Toast.js), or null when there is none
  const [toast, setToast] = useState(null);

  // Reads the person's name and role from Firestore and saves the user in state
  async function loadUser(firebaseUser) {
    if (!firebaseUser) {
      setUser(null);
      return;
    }
    let profile = null;
    try {
      profile = await getProfile(firebaseUser.uid); // { name, email, role }
    } catch (err) {
      console.error("Could not read the profile:", err);
    }
    setUser({
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      name: profile ? profile.name : "",
      role: profile ? profile.role : "",
      // Dec 3: the profile picture's address, or null (the avatar then shows the initials)
      photoUrl: profile ? userPhotoUrl(firebaseUser.uid, profile.photoVersion) : null,
    });
  }

  // When the app opens, ask Firebase to tell us whenever someone logs in or out.
  // onAuthStateChanged is like a doorbell: Firebase rings it on every log in and log out.
  useEffect(() => {
    if (!firebaseReady) return;
    const stopListening = onAuthStateChanged(auth, async (firebaseUser) => {
      // A different person (or nobody) is logged in now: load THEIR saved cart, or an empty one
      setCart(firebaseUser ? loadSavedCart(firebaseUser.uid) : []);
      await loadUser(firebaseUser);
      setCheckingLogin(false);
    });
    return stopListening; // stop listening when the app closes
  }, []);

  // Every time the cart changes, save a copy in the browser ([cart, user] = run when either changes)
  useEffect(() => {
    if (!user) return; // nobody is logged in, so there is no cart to save
    try {
      localStorage.setItem(cartKey(user.uid), JSON.stringify(cart));
    } catch {
      // the browser blocked localStorage (like some private windows): the cart still works until a reload
    }
  }, [cart, user]);

  // Pages call notify() to show a pop-up message, like notify("Listing deleted.").
  // type is "success" (green, the default) or "error" (red).
  // actionText and onAction add a button to the message, like an "Undo" button.
  function notify(text, type = "success", actionText = "", onAction = null) {
    setToast({ text: text, type: type, actionText: actionText, onAction: onAction });
  }

  // Register uses this: the name and role are saved a moment AFTER Firebase logs the new
  // person in, so we read the profile again.
  function refreshUser() {
    return loadUser(auth.currentUser);
  }

  // No Firebase keys in client/.env yet: explain how to fix it instead of showing a blank page
  if (!firebaseReady) {
    return (
      <div className="setup-message" role="alert">
        <h1>Firebase keys are missing</h1>
        <p>
          Copy <code>client/.env.example</code> to <code>client/.env</code>, paste your Firebase
          keys, then stop <code>npm start</code> and run it again.
        </p>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <MainLayout user={user} cart={cart} toast={toast} onCloseToast={() => setToast(null)} notify={notify}>
        <Routes>
          <Route path="/login" element={<Login user={user} />} />
          <Route path="/register" element={<Register user={user} refreshUser={refreshUser} />} />
          {/* "/" (Dec 3): visitors see the landing page (Home). Logged-in people see THEIR
              dashboard instead, which is different for farmers and buyers (Dashboard.js). */}
          <Route
            path="/"
            element={checkingLogin ? <Loading /> : user ? <Dashboard user={user} /> : <Home user={user} />}
          />
          {/* ProtectedRoute: only for logged-in people (and for some pages, only one role) */}
          <Route
            path="/prices"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <MarketPrices />
              </ProtectedRoute>
            }
          />
          <Route
            path="/crops/:cropName"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <CropDetails />
              </ProtectedRoute>
            }
          />
          <Route
            path="/marketplace"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <Marketplace user={user} cart={cart} setCart={setCart} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-listings"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin} role="farmer">
                <MyListings user={user} notify={notify} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/cart"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin} role="buyer">
                <Cart cart={cart} setCart={setCart} notify={notify} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/orders"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <Orders user={user} notify={notify} />
              </ProtectedRoute>
            }
          />
          {/* Added Dec 3: one listing, a farmer's profile, Following, requests, demand, messages */}
          <Route
            path="/listings/:id"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <ListingDetails user={user} cart={cart} setCart={setCart} notify={notify} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/farmers/:id"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <FarmerProfile user={user} cart={cart} setCart={setCart} notify={notify} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/following"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin} role="buyer">
                <Following user={user} notify={notify} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/requests"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin} role="buyer">
                <Requests user={user} notify={notify} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/demand"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin} role="farmer">
                <Demand user={user} />
              </ProtectedRoute>
            }
          />
          {/* Two addresses, one page: /messages (the inbox) and /messages/<their id> (one chat) */}
          <Route
            path="/messages"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <Messages user={user} notify={notify} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/messages/:otherId"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <Messages user={user} notify={notify} />
              </ProtectedRoute>
            }
          />
          {/* Dec 3: all my notifications (the bell's "See all") */}
          <Route
            path="/notifications"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <Notifications user={user} />
              </ProtectedRoute>
            }
          />
          {/* Dec 3: Edit profile, the picture and the username (farmers and buyers) */}
          <Route
            path="/profile"
            element={
              <ProtectedRoute user={user} checkingLogin={checkingLogin}>
                <EditProfile user={user} refreshUser={refreshUser} notify={notify} />
              </ProtectedRoute>
            }
          />
          {/* Any other address: a "Page not found" page with a way back (NotFound.js) */}
          <Route path="*" element={checkingLogin ? <Loading /> : <NotFound user={user} />} />
        </Routes>
      </MainLayout>
    </BrowserRouter>
  );
}

export default App;
