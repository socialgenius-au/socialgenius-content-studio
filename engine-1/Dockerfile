FROM node:24-slim AS frontend
WORKDIR /build
COPY package*.json ./
RUN npm ci
COPY index.html main.jsx LocationPanel.jsx Qualification.jsx BusinessEligibility.jsx GbpApproved.jsx GbpApproved.css app.css ./
COPY public ./public
RUN npm exec vite build

FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py audit.py checks.py fixtures.py pilot.py website.py eligibility.py discovery.py rules.txt ./
COPY migrations ./migrations
COPY --from=frontend /build/dist ./dist
CMD ["sh", "-c", "exec uvicorn app:app --no-access-log --host 0.0.0.0 --port ${PORT:-8000}"]
