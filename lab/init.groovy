import jenkins.model.Jenkins
import hudson.model.User
import hudson.security.FullControlOnceLoggedInAuthorizationStrategy
import hudson.security.HudsonPrivateSecurityRealm
import jenkins.security.ApiTokenProperty

def jenkins = Jenkins.get()
def password = System.getenv('LAB_PASSWORD')
def token = System.getenv('LAB_TOKEN')
assert password && token
if (!(jenkins.securityRealm instanceof HudsonPrivateSecurityRealm)) {
    def realm = new HudsonPrivateSecurityRealm(false)
    jenkins.setSecurityRealm(realm)
    def authorization = new FullControlOnceLoggedInAuthorizationStrategy()
    authorization.setAllowAnonymousRead(false)
    jenkins.setAuthorizationStrategy(authorization)
    jenkins.save()
}
def user = User.getById('studio', false)
if (!user?.getProperty(HudsonPrivateSecurityRealm.Details)) {
    user = jenkins.securityRealm.createAccount('studio', password)
}
def store = user.getProperty(ApiTokenProperty).tokenStore
if (!store.tokenList.any { it.name == 'Jenkins Parameter Studio' }) {
    store.addFixedNewToken('Jenkins Parameter Studio', token, null)
    user.save()
}
new ProcessBuilder('git', 'daemon', '--reuseaddr', '--listen=127.0.0.1', '--export-all', '--base-path=/tmp/studio-git', '/tmp/studio-git').inheritIO().start()
