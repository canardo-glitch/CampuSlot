function activeSessionUser(req, user) {
  if (user && user.status === 'active') return user;
  if (req.session?.user_id) delete req.session.user_id;
  return null;
}

module.exports = { activeSessionUser };
