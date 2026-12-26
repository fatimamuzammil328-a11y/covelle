import React, { useEffect, useRef, useState } from "react";
import HeroArt from "../components/HeroArt";
import { Check, Mail } from "../components/Icons";
import { CONTACT_INFO } from "../data/contactInfo";
import { api } from "../services/api";

const EMPTY = { name: "", email: "", subject: "", message: "" };
const MAX = { name: 80, email: 254, subject: 120, message: 2000 };
const FIELDS = Object.keys(EMPTY);
const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;.]{2,}$/;

function validate(form) {
  const v = Object.fromEntries(FIELDS.map((k) => [k, form[k].trim()]));
  const errors = {};
  if (v.name.length < 2) errors.name = "Please enter your name.";
  if (!v.email) errors.email = "Please enter your email address.";
  else if (!EMAIL_RE.test(v.email)) errors.email = "Please enter a valid email, like name@example.com.";
  if (v.subject.length < 3) errors.subject = "Please enter a subject (at least 3 characters).";
  if (v.message.length < 10) errors.message = "Please write a little more (at least 10 characters).";
  return { values: v, errors };
}

function Field({ id, label, error, hint, children }) {
  return (
    <div className="field">
      <label htmlFor={`ct-${id}`}>{label}</label>
      {children}
      {error && <span className="field-err" id={`ct-${id}-err`}>{error}</span>}
      {hint}
    </div>
  );
}

function ContactDetails({ info, socials }) {
  const { email, phone, address, isSample } = info;
  return (
    <aside className="panel soft contact-info" aria-label="Contact details">
      <h4>Other ways to reach us</h4>
      {isSample && <p className="sample-note">Sample contact details. Please use the form to reach us.</p>}
      <ul style={{ marginTop: 20 }}>
        {email && (
          <li><small>Email</small>{isSample ? <span>{email}</span> : <a href={`mailto:${email}`}>{email}</a>}</li>
        )}
        {phone && (
          <li><small>Phone</small>{isSample ? <span>{phone}</span> : <a href={`tel:${phone.replace(/[^+\d]/g, "")}`}>{phone}</a>}</li>
        )}
        {address && <li><small>Address</small><span>{address}</span></li>}
        {socials.length > 0 && (
          <li>
            <small>Social</small>
            <span className="socials">
              {socials.map(([name, url]) => (
                <a key={name} href={url} target="_blank" rel="noreferrer">{name}</a>
              ))}
            </span>
          </li>
        )}
      </ul>
    </aside>
  );
}

export default function Contact() {
  const [form, setForm] = useState(EMPTY);
  const [trap, setTrap] = useState("");
  const [errors, setErrors] = useState({});
  const [failure, setFailure] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const doneRef = useRef(null);

  useEffect(() => {
    document.title = "Contact us · Covelle Digital Wardrobe";
  }, []);

  useEffect(() => {
    if (!sent || !doneRef.current) return;
    doneRef.current.focus({ preventScroll: true });
    doneRef.current.scrollIntoView({ block: "center" });
  }, [sent]);

  const socials = Object.entries(CONTACT_INFO.social).filter(([, url]) => url);
  const hasDetails = Boolean(CONTACT_INFO.email || CONTACT_INFO.phone || CONTACT_INFO.address || socials.length);

  const bind = (key) => ({
    id: `ct-${key}`,
    name: key,
    value: form[key],
    maxLength: MAX[key],
    required: true,
    "aria-invalid": Boolean(errors[key]),
    "aria-describedby": errors[key] ? `ct-${key}-err` : undefined,
    onChange: (e) => {
      const { value } = e.target;
      setForm((f) => ({ ...f, [key]: value }));
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    },
  });

  const submit = async (e) => {
    e.preventDefault();
    if (sending) return;
    setFailure("");
    const { values, errors: found } = validate(form);
    setErrors(found);
    const firstBad = FIELDS.find((k) => found[k]);
    if (firstBad) {
      document.getElementById(`ct-${firstBad}`)?.focus();
      return;
    }
    setSending(true);
    try {
      const res = await api.sendContactMessage({ ...values, contact_ref: trap });
      if (!res.ok) throw new Error("Unexpected reply from the server");
      setForm(EMPTY);
      setSent(true);
    } catch (err) {
      // Only our own API's 400/503 messages are written for visitors.
      const friendly = [400, 503].includes(err.status) && !err.message.startsWith("Request failed");
      setFailure(friendly ? err.message : "We couldn't send your message. Please check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <section className="page-hero with-art">
        <HeroArt page="contact" />
        <div className="container">
          <div className="row">
            <div>
              <h1>Contact <em>us</em></h1>
              <p className="lede">Have a question, an idea or a problem with your wardrobe? Send us a message.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="container sec-tight">
        <div className={`contact-grid ${hasDetails ? "" : "solo"}`}>
          <div className="panel contact-form">
            {sent ? (
              <div className="contact-done" role="status" tabIndex={-1} ref={doneRef}>
                <div className="tick"><Check /></div>
                <h3>Message sent</h3>
                <p>Thank you for writing to us. We have received your message.</p>
                <button type="button" className="btn btn-outline" onClick={() => setSent(false)}>
                  Send another message
                </button>
              </div>
            ) : (
              <form onSubmit={submit} noValidate>
                <div>
                  <h3>Send a message</h3>
                  <p className="small muted" style={{ marginTop: 6 }}>All fields are required.</p>
                </div>
                <div className="two">
                  <Field id="name" label="Your name" error={errors.name}>
                    <input className="input" autoComplete="name" {...bind("name")} />
                  </Field>
                  <Field id="email" label="Email address" error={errors.email}>
                    <input className="input" type="email" autoComplete="email" {...bind("email")} />
                  </Field>
                </div>
                <Field id="subject" label="Subject" error={errors.subject}>
                  <input className="input" {...bind("subject")} />
                </Field>
                <Field
                  id="message"
                  label="Message"
                  error={errors.message}
                  hint={<span className="hint">{form.message.length} / {MAX.message} characters</span>}
                >
                  <textarea className="textarea" rows={6} {...bind("message")} />
                </Field>
                <div className="trap" aria-hidden="true">
                  <label htmlFor="ct-ref">Leave this field empty</label>
                  <input id="ct-ref" name="contact_ref" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
                </div>
                {failure && (
                  <div className="contact-alert" role="alert">{failure} Your text is still here.</div>
                )}
                <button type="submit" className="btn btn-primary" disabled={sending}>
                  <Mail /> {sending ? "Sending…" : "Send message"}
                </button>
              </form>
            )}
          </div>
          {hasDetails && <ContactDetails info={CONTACT_INFO} socials={socials} />}
        </div>
      </section>
    </>
  );
}
