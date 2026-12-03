use laravel::http::{Middleware, Next, Response, StatusCode};
use laravel::prelude::Request;

use crate::models::User;

pub struct RequireAdmin;

impl Middleware for RequireAdmin {
    async fn handle(&self, request: Request, next: Next) -> laravel::Result<Response> {
        let Some(user) = request.user::<User>().await? else {
            return Err(laravel::Error::new(
                StatusCode::NOT_FOUND,
                std::io::Error::new(std::io::ErrorKind::NotFound, "Not found."),
            ));
        };

        if !user.is_admin() || user.is_suspended() {
            return Err(laravel::Error::new(
                StatusCode::NOT_FOUND,
                std::io::Error::new(std::io::ErrorKind::NotFound, "Not found."),
            ));
        }

        Ok(next.run(request).await)
    }
}
