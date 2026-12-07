FROM nginx/nginx-unprivileged:stable-alpine@sha256:6d0c064fead7c19190cfaefb10a39281936be40cf2420da36596c74b4ebd82fd

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html style.css favicon.svg /usr/share/nginx/html/

USER 101:101
EXPOSE 8080
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
