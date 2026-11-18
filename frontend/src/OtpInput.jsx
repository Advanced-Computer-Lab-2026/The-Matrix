import React, { useRef } from "react";

export function OtpInput({ value, onChange, disabled }) {
  const inputs = useRef([]);
  const digits = Array.from({ length: 6 }, (_, index) => value[index] || "");
  function enter(index, text) {
    const numbers = text.replace(/\D/g, "").slice(0, 6 - index);
    const next = [...digits];
    if (!numbers) next[index] = "";
    else numbers.split("").forEach((digit, offset) => { next[index + offset] = digit; });
    onChange(next.map(digit => digit || " ").join("").trimEnd());
    if (numbers) inputs.current[Math.min(index + numbers.length, 5)]?.focus();
  }
  return <fieldset className="otp-field" disabled={disabled}>
    <legend>One-time password</legend>
    <div className="otp-digits">{digits.map((digit, index) => <input key={index}
      ref={element => { inputs.current[index] = element; }} type="text" inputMode="numeric" pattern="[0-9]"
      aria-label={`Code digit ${index + 1}`} autoComplete={index === 0 ? "one-time-code" : "off"}
      autoFocus={index === 0} required value={digit.trim()} onFocus={event => event.target.select()}
      onChange={event => enter(index, event.target.value)}
      onPaste={event => { event.preventDefault(); enter(index, event.clipboardData.getData("text")); }}
      onKeyDown={event => {
        if (event.key === "Backspace" && !digit.trim() && index > 0) { event.preventDefault(); enter(index - 1, ""); inputs.current[index - 1]?.focus(); }
        if (event.key === "ArrowLeft" && index > 0) { event.preventDefault(); inputs.current[index - 1]?.focus(); }
        if (event.key === "ArrowRight" && index < 5) { event.preventDefault(); inputs.current[index + 1]?.focus(); }
      }} />)}</div>
    <p>Enter the six-digit code from your email.</p>
  </fieldset>;
}
