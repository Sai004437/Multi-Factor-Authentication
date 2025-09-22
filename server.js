require('dotenv').config();
const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const nodemailer = require('nodemailer');
const speakeasy = require('speakeasy');
const qrcode = require('qrcode');

const app = express();
app.use(express.static('public'));
app.use(bodyParser.urlencoded({ extended: false }));
app.use(session({ secret: 'secret', resave: false, saveUninitialized: false }));
app.use(passport.initialize());
app.use(passport.session());


const users = []; // In-memory user store

passport.use(new LocalStrategy((username, password, done) => {
    const user = users.find(u => u.username === username);
    if (!user || user.password !== password) {
        return done(null, false, { message: 'Invalid credentials' });
    }
    return done(null, user);
}));

passport.serializeUser((user, done) => done(null, user.username));
passport.deserializeUser((username, done) => {
    const user = users.find(u => u.username === username);
    done(null, user);
});

app.set('view engine', 'ejs');

// Routes
app.get('/', (req, res) => res.render('index'));
app.get('/register', (req, res) => res.render('register'));
app.post('/register', (req, res) => {
    const { username, password, email } = req.body;
    users.push({ username, password, email });
    res.redirect('/login');
});
app.get('/login', (req, res) => res.render('login'));
app.post('/login', passport.authenticate('local', { failureRedirect: '/login' }), async (req, res) => {
    const secret = speakeasy.generateSecret();
    req.session.secret = secret.base32;
    const token = speakeasy.totp({ secret: secret.base32, encoding: 'base32' });

    console.log('Generated 2FA Code:', token);
    console.log('User Email:', req.user.email);

    // Generate QR Code
    const otpAuthUrl = speakeasy.otpauthURL({ secret: secret.base32, label: req.user.email, issuer: 'YourApp' });

    try {
        const dataUrl = await qrcode.toDataURL(otpAuthUrl);
        console.log('Generated QR Code URL:', dataUrl);

        // Send token via email
        const transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: process.env.EMAIL_USER,
                pass: process.env.EMAIL_PASS
            }
        });

        const mailOptions = {
            from: 'xyz',
            to: req.user.email,
            subject: 'Your 2FA Code',
            text: `Your 2FA code is: ${token}`,
            html: `<p>Your 2FA code is: ${token}</p><p>Scan the QR code below with your authenticator app:</p><img src="${dataUrl}" alt="QR Code" />`
        };

        transporter.sendMail(mailOptions, (error, info) => {
            if (error) {
                return console.log('Error sending email:', error);
            }
            console.log('Email sent:', info.response);
        });

        res.redirect('/2fa');
    } catch (err) {
        console.log('Error generating QR code:', err);
        res.redirect('/login');
    }
});

app.get('/2fa', (req, res) => res.render('2fa', { message: null }));
app.post('/2fa', (req, res) => {
    console.log('Entered 2FA Code:', req.body.token);
    console.log('Session Secret:', req.session.secret);

    const tokenValidates = speakeasy.totp.verify({
        secret: req.session.secret,
        encoding: 'base32',
        token: req.body.token,
        window: 1 // This allows a little time tolerance in case of time drift
    });

    if (tokenValidates) {
        res.render('2fa', { message: 'Valid 2FA code. Authentication successful!' });
    } else {
        res.render('2fa', { message: 'Invalid 2FA code. Please try again.' });
    }
});

app.listen(3000, () => console.log('Server running on http://localhost:3000'));

process.on('uncaughtException', (err) => {
    console.error('There was an uncaught error', err);
});
