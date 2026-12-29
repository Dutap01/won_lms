# 로컬 개발 컨테이너 (run_docker.sh 가 사용): docker build --target dev -t won_lms-dev .
# 배포는 프론트엔드만 — GitHub Actions 가 시연 모드로 빌드해 Vercel 에 올린다 (docs/deployment.md)

# ---- 도구 세팅 (공통) ----
# postgresql: 개발 DB + jOOQ 코드 생성용 (Flyway 로 스키마를 만든 뒤 코드 생성)
FROM ubuntu:26.04 AS base
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 TZ=Asia/Seoul
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tzdata openjdk-21-jdk-headless maven postgresql
COPY setting-script/install_node.sh /tmp/install_node.sh
RUN bash /tmp/install_node.sh
COPY setting-script/pg_local.sh /usr/local/bin/pg_local
RUN chmod +x /usr/local/bin/pg_local

# ---- 개발 ----
FROM base AS dev
RUN apt-get update \
 && apt-get install -y --no-install-recommends git curl net-tools locales \
 && locale-gen ko_KR.UTF-8 \
 && rm -rf /var/lib/apt/lists/*
ENV LANG=ko_KR.UTF-8 LC_ALL=ko_KR.UTF-8
WORKDIR /won_lms
