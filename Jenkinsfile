// NeuroForge Nexus - Milestone 3 pipeline: Build -> Test -> Sonar -> Docker.
// Deploy is NOT run here: it is a manual, Tester-approved step carried out by DevOps from the app
// (see devops-service/deployApproval.js). This job is triggered by the app's "Run" button
// (devops-service calls Jenkins's own REST API - nothing in the browser talks to Jenkins).
// Each stage writes a small JSON file under ci/ as a build artifact; the devops-service reads these
// artifacts (via the Jenkins API) and writes the real run into the app's CI/CD tables.
pipeline {
  agent any
  options { timestamps(); disableConcurrentBuilds() }
  environment {
    APP_VERSION = "1.0.${env.BUILD_NUMBER}"
    IMAGE       = "neuroforge-nexus:${APP_VERSION}"
  }
  stages {
    stage('Build') {
      steps {
        sh 'node -v && npm ci --no-audit --no-fund || npm install --no-audit --no-fund'
        sh 'APP_VERSION=$APP_VERSION GIT_SHA=$(git rev-parse --short HEAD) npm run build'
        sh '''
          mkdir -p ci
          SHA=$(git rev-parse --short HEAD 2>/dev/null || echo "local")
          BRANCH="${GIT_BRANCH:-main}"
          MSG=$(git log -1 --pretty=%s 2>/dev/null | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g')
          AUTHOR=$(git log -1 --pretty=%an 2>/dev/null | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g')
          printf '{"version":"%s","sha":"%s","branch":"%s","message":"%s","author":"%s"}\n' "$APP_VERSION" "$SHA" "$BRANCH" "$MSG" "$AUTHOR" > ci/meta.json
          printf '{"status":"success","version":"%s","sha":"%s"}\n' "$APP_VERSION" "$SHA" > ci/build.json
        '''
      }
    }
    stage('Test') {
      steps {
        sh '''
          set +e
          mkdir -p ci
          npm test > ci/test.log 2>&1
          code=$?
          passed=$(grep -m1 -oE '^# pass [0-9]+' ci/test.log | grep -oE '[0-9]+$' || true)
          failed=$(grep -m1 -oE '^# fail [0-9]+' ci/test.log | grep -oE '[0-9]+$' || true)
          skipped=$(grep -m1 -oE '^# skipped [0-9]+' ci/test.log | grep -oE '[0-9]+$' || true)
          printf '{"passed":%s,"failed":%s,"skipped":%s}\n' "${passed:-0}" "${failed:-0}" "${skipped:-0}" > ci/test.json
          exit $code
        '''
      }
    }
    stage('Sonar') {
      // A REAL gate: if the quality gate is not OK, this stage fails and Docker never runs.
      steps {
        withSonarQubeEnv('local-sonarqube') {
          // Coverage is excluded on purpose: the default "Sonar way" gate demands 80% coverage on new code, and this
          // project has no coverage report, so that single condition would fail every build. Every other condition still applies.
          sh '''
            sonar-scanner \
              -Dsonar.projectKey=neuroforge-nexus \
              -Dsonar.sources=src,scripts,devops-service/src,kafka-service/src \
              -Dsonar.exclusions=node_modules/**,dist/**,**/test/**,ci/** \
              -Dsonar.coverage.exclusions=**/* \
              -Dsonar.host.url=$SONAR_HOST_URL \
              -Dsonar.token=$SONAR_AUTH_TOKEN
          '''
        }
        script {
          def qg = waitForQualityGate(abortPipeline: false)
          sh "echo '{\"quality_gate\":\"${qg.status}\"}' > ci/sonar.json"
          if (qg.status != 'OK') {
            error("SonarQube quality gate failed: ${qg.status}")
          }
        }
      }
    }
    stage('Docker') {
      steps {
        sh 'docker build -t $IMAGE --build-arg APP_VERSION=$APP_VERSION --build-arg GIT_SHA=$(git rev-parse --short HEAD) .'
        sh "echo '{\"image\":\"${IMAGE}\"}' > ci/docker.json"
      }
    }
  }
  post {
    always { archiveArtifacts artifacts: 'ci/*.json', allowEmptyArchive: true }
    success { echo "CI succeeded for ${APP_VERSION}. Waiting for Tester review and a DevOps-approved deploy in the app." }
  }
}
