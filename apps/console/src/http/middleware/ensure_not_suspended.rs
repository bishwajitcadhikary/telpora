use laravel::http::{Middleware, Next, Redirect, Response};
use laravel::prelude::{IntoResponse, Request};

use crate::models::User;

/// Rejects any authenticated web request belonging to a suspended user and invalidates their session.
pub struct EnsureNotSuspended;

impl Middleware for EnsureNotSuspended {
    async fn handle(&self, request: Request, next: Next) -> laravel::Result<Response> {
        if let Some(user) = request.user::<User>().await?
            && user.is_suspended()
        {
            if let Ok(session) = request.session() {
                let _ = session.invalidate();
            }
            return Ok(Redirect::to("/login")
                .with("status", "Your account has been suspended.")
                .into_response());
        }

        Ok(next.run(request).await)
    }
}
