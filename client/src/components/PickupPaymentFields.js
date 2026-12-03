// PickupPaymentFields.js: the pickup and payment part of a form (added Dec 3).
// The farmer uses it in TWO places: "Send an offer" in Messages (OfferForm.js) and "Accept order"
// on the Orders page. Instead of typing, the farmer CHOOSES:
//   - Pickup location: a list made from the listing's town (pickupPlaces in constants.js)
//   - Pickup notes: optional extra directions, like "Saturday 7-10 AM, near the waiting shed"
//   - Payment method: Cash on pickup, GCash, Maya or Bank transfer
// value = { pickupLocation, pickupNotes, paymentMethod }; onChange gets the whole new value.
import { PAYMENT_METHODS, OTHER_PLACE, pickupPlaces } from "../constants";

// The starting value: the first place in the list and Cash on pickup
export function startPickupPayment(town) {
  return { pickupLocation: pickupPlaces(town)[0], pickupNotes: "", paymentMethod: PAYMENT_METHODS[0] };
}

// Checks the choice the same way the server does (server/pickup.js). Gives back a message or "".
export function pickupPaymentProblem(value) {
  if (!value.pickupLocation) return "Choose a pickup location.";
  if (value.pickupNotes.trim().length > 200) return "Keep the pickup notes under 200 characters.";
  if (value.pickupLocation === OTHER_PLACE && value.pickupNotes.trim().length < 5) {
    return "You chose Other place: write the place in the pickup notes.";
  }
  if (!value.paymentMethod) return "Choose a payment method.";
  return "";
}

function PickupPaymentFields({ idPrefix, town, value, onChange }) {
  // Changes one field and keeps the others
  function set(field, fieldValue) {
    onChange({ ...value, [field]: fieldValue });
  }
  return (
    <>
      <div className="form-row-2">
        <div className="field">
          <label htmlFor={`${idPrefix}-place`}>Pickup location</label>
          <select id={`${idPrefix}-place`} value={value.pickupLocation} onChange={(e) => set("pickupLocation", e.target.value)}>
            {pickupPlaces(town).map((place) => (
              <option key={place} value={place}>
                {place}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-payment`}>Payment method</label>
          <select id={`${idPrefix}-payment`} value={value.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value)}>
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-notes`}>
          Pickup notes {value.pickupLocation !== OTHER_PLACE && <span className="optional">(optional)</span>}
        </label>
        <textarea
          id={`${idPrefix}-notes`}
          rows="2"
          maxLength={200}
          value={value.pickupNotes}
          onChange={(e) => set("pickupNotes", e.target.value)}
          placeholder={value.pickupLocation === OTHER_PLACE ? "Write the place, e.g. Brgy. Poblacion waiting shed" : "e.g. Saturday 7 to 10 AM. Text me when you arrive."}
        />
      </div>
    </>
  );
}

export default PickupPaymentFields;
