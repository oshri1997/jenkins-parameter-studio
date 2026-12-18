ARG JENKINS_IMAGE=jenkins/jenkins:lts-jdk21
FROM ${JENKINS_IMAGE}
COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt
COPY init.groovy /usr/share/jenkins/ref/init.groovy.d/studio-lab.groovy.override
RUN git init --initial-branch=main /tmp/studio-source \
 && git -C /tmp/studio-source -c user.name=Lab -c user.email=lab@localhost commit --allow-empty -m Initial \
 && git -C /tmp/studio-source tag v1.2 \
 && git -C /tmp/studio-source branch feature/demo \
 && git clone --bare /tmp/studio-source /tmp/studio-git/demo.git
