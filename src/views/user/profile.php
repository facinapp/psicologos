<!-- User Profile -->
<div class="container my-5">
    <div class="row">
        <div class="col-12">
            <h2><i class="bi bi-person-gear me-2"></i>My Profile</h2>
            <p class="text-muted">Update your personal information and account settings.</p>
        </div>
    </div>

    <?php if (isset($_GET['success'])): ?>
        <div class="alert alert-success alert-dismissible fade show">
            <i class="bi bi-check-circle me-2"></i>Profile updated successfully!
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        </div>
    <?php endif; ?>

    <?php if (isset($errors) && !empty($errors)): ?>
        <div class="alert alert-danger alert-dismissible fade show">
            <i class="bi bi-exclamation-triangle me-2"></i>
            <ul class="mb-0">
                <?php foreach ($errors as $error): ?>
                    <li><?= htmlspecialchars($error) ?></li>
                <?php endforeach; ?>
            </ul>
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        </div>
    <?php endif; ?>

    <div class="row">
        <div class="col-md-8">
            <div class="card">
                <div class="card-header">
                    <h5 class="mb-0"><i class="bi bi-pencil me-2"></i>Edit Profile</h5>
                </div>
                <div class="card-body">
                    <form action="/profile" method="POST">
                        <div class="row">
                            <div class="col-md-6">
                                <label for="full_name" class="form-label">Full Name</label>
                                <input type="text" class="form-control" id="full_name" name="full_name" 
                                       value="<?= htmlspecialchars($user['full_name']) ?>" required>
                            </div>
                            <div class="col-md-6">
                                <label for="email" class="form-label">Email Address</label>
                                <input type="email" class="form-control" id="email" name="email" 
                                       value="<?= htmlspecialchars($user['email']) ?>" required>
                            </div>
                        </div>
                        <div class="row mt-3">
                            <div class="col-md-6">
                                <label for="username" class="form-label">Username</label>
                                <input type="text" class="form-control" id="username" 
                                       value="<?= htmlspecialchars($user['username']) ?>" disabled>
                                <small class="form-text text-muted">Username cannot be changed</small>
                            </div>
                            <div class="col-md-6">
                                <label for="role" class="form-label">Account Type</label>
                                <input type="text" class="form-control" id="role" 
                                       value="<?= ucfirst($user['role']) ?>" disabled>
                            </div>
                        </div>
                        <div class="row mt-4">
                            <div class="col-12">
                                <button type="submit" class="btn btn-primary">
                                    <i class="bi bi-check-circle me-2"></i>Update Profile
                                </button>
                                <a href="/dashboard" class="btn btn-secondary ms-2">
                                    <i class="bi bi-arrow-left me-2"></i>Back to Dashboard
                                </a>
                            </div>
                        </div>
                    </form>
                </div>
            </div>
        </div>
        
        <div class="col-md-4">
            <div class="card">
                <div class="card-header">
                    <h5 class="mb-0"><i class="bi bi-info-circle me-2"></i>Account Information</h5>
                </div>
                <div class="card-body">
                    <p><strong>Member Since:</strong><br>
                    <?= isset($user['created_at']) && $user['created_at'] ? date('F j, Y', strtotime($user['created_at'])) : 'Unknown' ?></p>
                    
                    <p><strong>Last Updated:</strong><br>
                    <?= isset($user['updated_at']) && $user['updated_at'] ? date('F j, Y', strtotime($user['updated_at'])) : 'Never' ?></p>
                    
                    <hr>
                    
                    <h6>Security</h6>
                    <p class="text-muted">
                        <i class="bi bi-shield-check text-success me-1"></i>
                        Your account is secure
                    </p>
                    
                    <button class="btn btn-outline-warning btn-sm" disabled>
                        <i class="bi bi-key me-1"></i>Change Password
                        <small class="d-block">Coming soon</small>
                    </button>
                </div>
            </div>
        </div>
    </div>
</div>
