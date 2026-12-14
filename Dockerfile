FROM apify/actor-node:20

COPY --chown=myuser:myuser package*.json ./

RUN npm ci --omit=dev --audit=false

COPY --chown=myuser:myuser . ./

CMD ["node", "src/main.js"]
