# Deploying Gladstone Deklu's Website on Proxmox (LXC)
## IP-only setup — domain can be added later with no structural changes

---

## OVERVIEW

```
Your machine  →  Proxmox host  →  LXC container (Ubuntu 22.04)
                                      ├── Nginx  (serves HTML files on port 80)
                                      └── Node.js (runs server.js on port 3000)
```

Nginx sits in front. It serves your static HTML/CSS/JS files directly,
and forwards /api/* requests to Node.js. This is the standard, correct setup.

---

## PART 1 — CREATE THE LXC CONTAINER IN PROXMOX

### 1.1  Download the Ubuntu template

In the Proxmox web UI:
  1. Click your node name (left sidebar) → Storage → "local"
  2. Click "CT Templates" tab → "Templates" button
  3. Search for "ubuntu-22.04" → Download

### 1.2  Create the container

Click "Create CT" (top right) and fill in:

| Field            | Value                          |
|------------------|--------------------------------|
| Hostname         | gladstone-site                 |
| Password         | (set a strong root password)   |
| Template         | ubuntu-22.04-standard          |
| Disk size        | 8 GB  (plenty for this site)   |
| CPU cores        | 1                              |
| RAM              | 512 MB                         |
| Network – IPv4   | DHCP  (or set a static IP)     |

Check "Start after created", then click Finish.

### 1.3  Note the container's IP address

Once it starts, click the container → Summary tab.
You'll see the IP address listed — write it down, e.g. 192.168.1.50
This is what you'll use to access the site from your browser.

### 1.4  Set a static IP (recommended)

In the container console (click Console tab in Proxmox UI):

  nano /etc/netplan/10-lxc.yaml

Replace the contents with (use your own gateway/IP range):

  network:
    version: 2
    ethernets:
      eth0:
        addresses: [192.168.1.50/24]
        gateway4: 192.168.1.1
        nameservers:
          addresses: [8.8.8.8, 1.1.1.1]

Then apply:
  netplan apply

---

## PART 2 — INSTALL DEPENDENCIES INSIDE THE CONTAINER

Open the container console in Proxmox (click container → Console).

### 2.1  Update the system

  apt update && apt upgrade -y

### 2.2  Install Node.js 20

  apt install -y curl
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt install -y nodejs

Verify:
  node -v   # should print v20.x.x
  npm -v

### 2.3  Install Nginx

  apt install -y nginx

### 2.4  Install PM2 (keeps Node running after reboots)

  npm install -g pm2

---

## PART 3 — UPLOAD YOUR FILES

You'll copy files from your computer into the container.
Run these commands FROM YOUR OWN MACHINE (not the container).

### 3.1  Create the site folders on the container first

Back in the container console:

  mkdir -p /var/www/gladstone/public
  mkdir -p /var/www/gladstone/server

### 3.2  Copy files from your machine to the container

Open a terminal on your own machine. Replace 192.168.1.50 with your container IP.

--- Frontend files (HTML/CSS/JS/images) ---
  scp -r /path/to/your/site/pages/*     root@192.168.1.50:/var/www/gladstone/public/
  scp -r /path/to/your/site/css         root@192.168.1.50:/var/www/gladstone/public/
  scp -r /path/to/your/site/js          root@192.168.1.50:/var/www/gladstone/public/
  scp -r /path/to/your/site/images      root@192.168.1.50:/var/www/gladstone/public/
  scp -r /path/to/your/site/icons       root@192.168.1.50:/var/www/gladstone/public/

--- Backend files ---
  scp /path/to/server.js           root@192.168.1.50:/var/www/gladstone/server/
  scp /path/to/reset-password.js   root@192.168.1.50:/var/www/gladstone/server/
  scp /path/to/package.json        root@192.168.1.50:/var/www/gladstone/server/
  scp /path/to/.env                root@192.168.1.50:/var/www/gladstone/server/

NOTE: If you're on Windows and don't have scp, use WinSCP (free GUI tool).
Point it at your container IP, login as root, and drag-and-drop the files.

---

## PART 4 — CONFIGURE THE .env FILE

In the container console, edit the .env:

  nano /var/www/gladstone/server/.env

Set it to (replace the IP with your container's actual IP):

  PORT=3000
  FRONTEND_ORIGIN=http://192.168.1.50
  DEFAULT_ADMIN_PW=Olloncca12

Save: Ctrl+O → Enter → Ctrl+X

---

## PART 5 — INSTALL NODE PACKAGES AND SET THE PASSWORD

  cd /var/www/gladstone/server
  npm install
  node reset-password.js Olloncca12

You should see: ✓ Password updated successfully.

---

## PART 6 — START THE NODE SERVER WITH PM2

  cd /var/www/gladstone/server
  pm2 start server.js --name gladstone-api
  pm2 save
  pm2 startup

The last command prints a line starting with "sudo env PATH=...".
Copy and run that exact line — it makes PM2 restart automatically after reboots.

Check it's running:
  pm2 status
  pm2 logs gladstone-api

You should see:
  [boot] Admin password set from DEFAULT_ADMIN_PW env var.
  [server] Running on http://localhost:3000

---

## PART 7 — CONFIGURE NGINX

### 7.1  Create the site config

  nano /etc/nginx/sites-available/gladstone

Paste this exactly (replace 192.168.1.50 with your container IP):

  server {
      listen 80;
      server_name 192.168.1.50;

      root /var/www/gladstone/public;
      index home.html;

      # Serve static files directly
      location / {
          try_files $uri $uri/ =404;
      }

      # Forward all /api requests to Node.js
      location /api/ {
          proxy_pass         http://127.0.0.1:3000;
          proxy_http_version 1.1;
          proxy_set_header   Host              $host;
          proxy_set_header   X-Real-IP         $remote_addr;
          proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
          proxy_set_header   Connection        "";
      }
  }

Save: Ctrl+O → Enter → Ctrl+X

### 7.2  Enable the site and restart Nginx

  ln -s /etc/nginx/sites-available/gladstone /etc/nginx/sites-enabled/
  nginx -t
  systemctl restart nginx

`nginx -t` should print "syntax is ok" and "test is successful".
If it shows an error, re-check the config for typos.

---

## PART 8 — UPDATE script.js

Now that the server is running, open script.js on your machine and update line 7:

  const API_BASE = 'http://192.168.1.50';   // ← your container IP
  const BASE_URL = 'http://192.168.1.50';   // ← same

Then re-upload script.js:
  scp /path/to/script.js root@192.168.1.50:/var/www/gladstone/public/js/

---

## PART 9 — TEST EVERYTHING

Open your browser and go to:  http://192.168.1.50/home.html

Test checklist:
  □  Home page loads
  □  Carousel works
  □  Blogs page loads
  □  Triple-click the slogan → admin.html opens
  □  Log in with your password
  □  Dashboard loads, all 5 tabs visible
  □  Write a test post → Publish → check it appears on blogs page
  □  Subscribe modal → enter an email → check it saves (Subscribers tab in admin)
  □  Contact form → Submit → check no JS errors in browser console

---

## PART 10 — ADDING A DOMAIN LATER (when you're ready)

When you get a domain (e.g. gladstonedeklu.com):

1. At your domain registrar, create an A record:
     gladstonedeklu.com  →  your PUBLIC IP address
   (If Proxmox is behind a home router, you'll also need to port-forward
    port 80 and 443 from your router to the container IP.)

2. Update /etc/nginx/sites-available/gladstone:
     server_name gladstonedeklu.com www.gladstonedeklu.com;

3. Install a free SSL certificate (HTTPS):
     apt install -y certbot python3-certbot-nginx
     certbot --nginx -d gladstonedeklu.com -d www.gladstonedeklu.com

4. Update .env:
     FRONTEND_ORIGIN=https://gladstonedeklu.com

5. Update script.js:
     const API_BASE = 'https://gladstonedeklu.com';
     const BASE_URL = 'https://gladstonedeklu.com';

6. Restart everything:
     pm2 restart gladstone-api
     systemctl restart nginx

That's it — no structural changes needed.

---

## QUICK REFERENCE — USEFUL COMMANDS

  pm2 status                        # check if Node is running
  pm2 logs gladstone-api            # see server logs
  pm2 restart gladstone-api         # restart after uploading new server.js
  systemctl restart nginx           # restart Nginx after config changes
  nginx -t                          # test Nginx config before restarting
  node reset-password.js NewPass1   # reset admin password anytime

---

## FILE STRUCTURE ON THE CONTAINER

  /var/www/gladstone/
  ├── public/                  ← all frontend files Nginx serves
  │   ├── home.html
  │   ├── blogs.html
  │   ├── blog-view.html
  │   ├── blog-post1.html
  │   ├── about.html
  │   ├── approach.html
  │   ├── contact.html
  │   ├── resume.html
  │   ├── subscribe.html
  │   ├── admin.html
  │   ├── css/
  │   │   └── styles.css
  │   ├── js/
  │   │   └── script.js
  │   ├── images/
  │   └── icons/
  └── server/                  ← Node.js backend
      ├── server.js
      ├── reset-password.js
      ├── package.json
      ├── .env
      ├── node_modules/
      └── site.db              ← created automatically on first run
