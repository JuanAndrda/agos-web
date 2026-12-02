// MainLayout.js: the frame every page sits in. "children" is whichever page is open.
// It passes the user and the cart on to the Navbar, which shows the name and the cart count,
// and it shows the pop-up message (Toast) that pages send with notify().
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import Toast from "../components/Toast";

function MainLayout({ user, cart, toast, onCloseToast, notify, children }) {
  return (
    <div className="layout">
      {/* "Skip to content": the first thing the Tab key reaches, so keyboard users can jump past the menu */}
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Navbar user={user} cart={cart} notify={notify} />
      <main id="main" className="content">
        {children}
      </main>
      <Footer user={user} />
      <Toast toast={toast} onClose={onCloseToast} />
    </div>
  );
}

export default MainLayout;
