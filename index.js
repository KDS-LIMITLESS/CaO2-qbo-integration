import express from 'express';
import fetch from 'node-fetch';
import { configDotenv } from 'dotenv';

configDotenv({quiet: true})

const app = express();
app.use(express.json());

// In-memory token store
let tokenStore = {
  refreshToken: process.env.REFRESH_TOKEN
};

// Helper functions for token management
function getToken() {
  return tokenStore;
}
console.log(process.env.REFRESH_TOKEN)

function saveToken(json) {
  tokenStore = {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in * 1000)
  };
}

// Function to refresh access token
async function refreshAccessToken() {
  const tokens = getToken();
  if (!tokens.refreshToken) {
    throw new Error("No refresh token available");
  }

  const res = await fetch('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${Buffer.from(`${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken
    })
  });

  if (!res.ok) {
    throw new Error(`Failed to refresh token: ${res.statusText}`);
  }

  const json = await res.json();
  saveToken(json);
  console.log("Token refreshed:", tokenStore);
}

// Example: create QuickBooks customer from SugarCRM account
async function createCustomerInQuickBooks(accountName) {
  let tokens = getToken();

  // Refresh token if expired
  if (!tokens.accessToken || Date.now() >= tokens.expiresAt) {
    console.log("Access token expired or missing. Refreshing...");
    await refreshAccessToken();
    tokens = getToken();
  }

  const res = await fetch(`https://sandbox-quickbooks.api.intuit.com/v3/company/${process.env.QBO_REALM_ID}/customer`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${tokens.accessToken}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify({
      DisplayName: accountName
    })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create customer: ${text}`);
  }

  const data = await res.json();
  console.log("Customer created:", data);
}
;

// New endpoint to list customers from QuickBooks
app.get('/customers', async (req, res) => {
  try {
    let accessToken = await refreshAccessToken();
    accessToken = getToken()
    const realmId = process.env.QBO_REALM_ID; // Set in your env vars

    if (!accessToken) {
      return res.status(401).json({ error: 'Access token not set. Please authenticate first.' });
    }

    if (!realmId) {
      return res.status(400).json({ error: 'QuickBooks Realm ID not configured.' });
    }

    const url = `https://sandbox-quickbooks.api.intuit.com/v3/company/${realmId}/query?query=select%20*%20from%20Customer`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken.accessToken}`,
        'Accept': 'application/json',
        'Content-Type': 'application/text'
      }
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).send(errorText);
    }

    const data = await response.json();
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error fetching customers from QuickBooks' });
  }
});

// Get one customer
app.get('/customer/:name', async (req, res) => {
  try {
    let accessToken = await refreshAccessToken()
    accessToken = getToken();
    const realmId = process.env.QBO_REALM_ID;
    const customerName = encodeURIComponent(req.params.name);

    if (!accessToken) {
      return res.status(401).json({ error: 'Access token not set. Please authenticate first.' });
    }
    if (!realmId) {
      return res.status(400).json({ error: 'QuickBooks Realm ID not configured.' });
    }

    const url = `https://sandbox-quickbooks.api.intuit.com/v3/company/${realmId}/query?query=select%20*%20from%20Customer%20where%20DisplayName%20='${customerName}'`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken.accessToken}`,
        'Accept': 'application/json',
        'Content-Type': 'application/text'
      }
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).send(errorText);
    }

    const data = await response.json();
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error fetching customer from QuickBooks' });
  }
});


// Webhook to receive SugarCRM account creation
app.post('/sugar-webhook', async (req, res) => {
  try {
    console.log(req.body)
    const accountName = req.body.data.name;
    if (!accountName) {
      return res.status(400).send("Missing accountName");
    }
    await createCustomerInQuickBooks(accountName);
    res.status(200).send("Customer created in QuickBooks");
  } catch (err) {
    console.error(err);
    res.status(500).send(err.message);
  }
});
const PORT = process.env.PORT
app.listen(PORT || 3000, () => console.log("Middleware listening on port 3000"));
