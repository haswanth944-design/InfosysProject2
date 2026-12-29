# Jenkins for NeuroForge Nexus: the stock Jenkins image does not contain Node.js, the Docker command-line
# tool or a SonarQube scanner, and the Jenkinsfile needs all three. Mounting the host's docker.sock lets this
# container talk to your Docker Desktop engine; it does not provide the `docker` program itself.
FROM jenkins/jenkins:lts-jdk17
USER root

ARG SONAR_SCANNER_VERSION=6.2.1.4610

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg unzip git \
 && install -m 0755 -d /etc/apt/keyrings \
 # Node.js 20 (the version the app and its tests are written for)
 && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 # Docker command-line client + compose plugin (talks to the host engine through /var/run/docker.sock)
 && curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc \
 && chmod a+r /etc/apt/keyrings/docker.asc \
 && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo $VERSION_CODENAME) stable" > /etc/apt/sources.list.d/docker.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends docker-ce-cli docker-compose-plugin \
 # SonarScanner command-line (needs the Java that is already in this image)
 && curl -fsSL -o /tmp/sonar-scanner.zip "https://binaries.sonarsource.com/Distribution/sonar-scanner-cli/sonar-scanner-cli-${SONAR_SCANNER_VERSION}-linux-x64.zip" \
 && unzip -q /tmp/sonar-scanner.zip -d /opt \
 && ln -s /opt/sonar-scanner-${SONAR_SCANNER_VERSION}-linux-x64/bin/sonar-scanner /usr/local/bin/sonar-scanner \
 && rm -rf /tmp/sonar-scanner.zip /var/lib/apt/lists/*

# Plugins the pipeline uses (existing ones in your jenkins_home are kept)
RUN jenkins-plugin-cli --plugins workflow-aggregator git pipeline-stage-view sonar credentials-binding timestamper
